/**
 * GlobePass — SovNation: the Earth map as a globe. The flat sheet curls into
 * a ball (globe/GlobeMotion.ts says how far it is), with a relief from the
 * Earth's true heights, clouds above it, the sky of the style in use around
 * it, and the war as space sees it.
 *
 * Made to cost little: the map is drawn into the ball's skin a few times a
 * second, not at each frame, and so are the clouds; the sky is drawn small.
 */

import { assetUrl } from "@sovnation/shared/AssetUrls";
import type { Da } from "../../../sovnation/Da";
import type { UnitState } from "../../types";
import type { GlobePose, Plunge } from "../globe/GlobeMotion";
import { GlobeNames } from "../globe/GlobeNames";
import type { PowerSource } from "../globe/GlobePowers";
import { GlobeProgram, type Uniforms } from "../globe/GlobeProgram";
import { GLOBE_SHADERS } from "../globe/GlobeShaders";
import {
  EDGE,
  facing,
  fromView,
  LIMB,
  onBall,
  sheetAngles,
} from "../globe/GlobeShape";
import { GlobeWar, type GlobeWarSource } from "../globe/GlobeWar";
import {
  createFullscreenQuad,
  createTexture2D,
  type RenderTarget,
  toTarget,
} from "../utils/GlUtils";
import type { SunState } from "../utils/SunPosition";
import type { EffectLevel } from "./EffectsPass";

/** Pieces of the sheet, across and down; the clouds need fewer. */
const SHEET = { across: 320, down: 160 };
const CLOUDS = { across: 128, down: 64 };
/** The clouds' picture, texels. */
const CLOUD_W = 720;
const CLOUD_H = 360;
/**
 * The map is drawn on the skin a strip at a time, so that no single frame
 * pays for it all; the seconds between two strips.
 */
const STRIPS = 8;
const STRIP_EVERY_S = 0.03;
/** Older than that, the whole of it is drawn again at once. */
const STALE_S = 1;
/** Seconds between two pictures of the clouds, of the sky. */
const CLOUDS_EVERY_S = 0.25;
const SKY_EVERY_S = 0.06;
/** How far the highest land stands out, and the lowest clouds fly, radii. */
const RISE = 0.075;
const CLOUD_LIFT = 0.022;
const CLOUD_STEP = 0.0085;
/** Slices of clouds by quality, each keeping only what is thicker. */
const SLICES: Record<EffectLevel, readonly number[]> = {
  full: [0.3, 0.45, 0.6, 0.75],
  light: [0.3, 0.48, 0.66],
  least: [0.33, 0.6],
};
const STYLE: Record<Da, number> = { atlas: 0, dossier: 1, crise: 2 };
/** Without a sun in the game, light comes from up there on the left. */
const LAMP: Vec = [-0.55, 0.5, 0.67];
/** The moon follows the sun round the world, that far behind it. */
const MOON_BEHIND = 1.95;
const MOON_LAT = 0.42;

type Vec = [number, number, number];

export interface GlobeScene {
  pose: GlobePose;
  /** Canvas pixels. */
  viewW: number;
  viewH: number;
  /** Canvas pixels in one CSS pixel. */
  perCss: number;
  style: Da;
  sun: SunState;
  /** Whether the flat map shows the night: without it, only the ball does. */
  flatNight: boolean;
  level: EffectLevel;
  /** The player's country, tiles; clouds stay off it. */
  home: { x: number; y: number } | null;
  flatBg: Vec;
  names: PowerSource;
  war: GlobeWarSource;
}

/** What the renderer draws of the flat map for the ball. */
export interface GlobePainter {
  /** The land, the countries and their borders, in plain daylight. */
  skin(wholeMap: Float32Array, w: number, h: number): void;
  /** The lights of the night over the whole map; the texture they are in. */
  lights(wholeMap: Float32Array, w: number, h: number): WebGLTexture;
}

interface Mesh {
  vao: WebGLVertexArrayObject;
  buffers: WebGLBuffer[];
  count: number;
}

export class GlobePass {
  private readonly ball: GlobeProgram;
  private readonly clouds: GlobeProgram;
  private readonly cloudsBake: GlobeProgram;
  private readonly space: GlobeProgram;
  private readonly enlarge: GlobeProgram;
  private readonly plunge: GlobeProgram;
  private readonly names: GlobeNames;
  private readonly war: GlobeWar;
  private readonly sheet: Mesh;
  private readonly cloudSheet: Mesh;
  private readonly quad: WebGLVertexArrayObject;
  private readonly wholeMap: Float32Array;

  private readonly skin: RenderTarget;
  private readonly relief: RenderTarget;
  private readonly cloudPicture: RenderTarget;
  private readonly sky: RenderTarget;
  private readonly noLights: WebGLTexture;
  private lights: WebGLTexture | null = null;
  private skinAt = -Infinity;
  private strip = 0;
  private cloudsAt = -Infinity;
  private skyAt = -Infinity;
  /** The sky last drawn: the same again while nothing moved. */
  private skyOf = "";
  private readonly start = performance.now();
  private disposed = false;

  constructor(
    private readonly gl: WebGL2RenderingContext,
    private readonly mapW: number,
    private readonly mapH: number,
    /** The map's terrain bytes, to tell land from sea. */
    private readonly terrain: () => WebGLTexture | null,
  ) {
    const program = (vert: string, frag: string, name: string) =>
      new GlobeProgram(gl, vert, frag, name);
    const S = GLOBE_SHADERS;
    this.ball = program(S.ballVert, S.ball, "ball");
    this.clouds = program(S.ballVert, S.clouds, "clouds");
    this.cloudsBake = program(S.quadVert, S.cloudsBake, "cloudsBake");
    this.space = program(S.quadVert, S.space, "space");
    this.enlarge = program(S.quadVert, S.enlarge, "enlarge");
    this.plunge = program(S.quadVert, S.plunge, "plunge");
    this.names = new GlobeNames(gl, mapW, mapH);
    this.war = new GlobeWar(gl, mapW, mapH);
    this.sheet = this.mesh(SHEET.across, SHEET.down);
    this.cloudSheet = this.mesh(CLOUDS.across, CLOUDS.down);
    this.quad = createFullscreenQuad(gl);
    this.wholeMap = new Float32Array([
      2 / mapW,
      0,
      0,
      0,
      -2 / mapH,
      0,
      -1,
      1,
      1,
    ]);

    // Half the map's width keeps the ball sharp without a huge texture.
    const w = Math.min(4096, Math.max(512, Math.round(mapW / 2)));
    const h = Math.max(256, Math.round((w * mapH) / mapW));
    this.skin = this.picture(w, h, gl.RGBA8, true);
    this.relief = this.picture(w, h, gl.RGBA8, true);
    this.cloudPicture = this.picture(CLOUD_W, CLOUD_H, gl.R8, false);
    this.sky = this.picture(1, 1, gl.RGBA8, false);
    this.noLights = createTexture2D(gl, {
      width: 1,
      height: 1,
      internalFormat: gl.RGBA8,
      format: gl.RGBA,
      type: gl.UNSIGNED_BYTE,
      data: new Uint8Array([0, 0, 0, 255]),
    });
    this.loadHeights();
  }

  // ------------------------------------------------------------ what it needs

  private mesh(across: number, down: number): Mesh {
    const gl = this.gl;
    const at = new Float32Array((across + 1) * (down + 1) * 2);
    let k = 0;
    for (let r = 0; r <= down; r++) {
      for (let c = 0; c <= across; c++) {
        at[k++] = c / across;
        at[k++] = r / down;
      }
    }
    const corners = new Uint16Array(across * down * 6);
    k = 0;
    for (let r = 0; r < down; r++) {
      for (let c = 0; c < across; c++) {
        const a = r * (across + 1) + c;
        const d = a + across + 1;
        corners.set([a, d, a + 1, a + 1, d, d + 1], k);
        k += 6;
      }
    }
    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    const points = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, points);
    gl.bufferData(gl.ARRAY_BUFFER, at, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const order = gl.createBuffer()!;
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, order);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, corners, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    return { vao, buffers: [points, order], count: corners.length };
  }

  /** A texture to draw into; `smooth`: with smaller copies, blended. */
  private picture(
    w: number,
    h: number,
    format: number,
    smooth: boolean,
  ): RenderTarget {
    const gl = this.gl;
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    const far = smooth ? gl.LINEAR_MIPMAP_LINEAR : gl.NEAREST;
    const near = smooth ? gl.LINEAR : gl.NEAREST;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, far);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, near);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const target = { tex, fbo: gl.createFramebuffer()!, w, h };
    this.resize(target, w, h, format);
    if (smooth) gl.generateMipmap(gl.TEXTURE_2D);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      tex,
      0,
    );
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return target;
  }

  private resize(t: RenderTarget, w: number, h: number, format: number): void {
    const gl = this.gl;
    t.w = w;
    t.h = h;
    const channels = format === gl.R8 ? gl.RED : gl.RGBA;
    gl.bindTexture(gl.TEXTURE_2D, t.tex);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      format,
      w,
      h,
      0,
      channels,
      gl.UNSIGNED_BYTE,
      null,
    );
  }

  /** The Earth's true heights, turned into slopes once they are here. */
  private loadHeights(): void {
    // Until then, flat land everywhere: lit, but smooth.
    this.bakeRelief(null);
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      if (!this.disposed) this.bakeRelief(img);
    };
    img.onerror = () => console.warn("globe: no heights, it stays smooth");
    img.src = assetUrl("images/globe/altitude.webp");
  }

  private bakeRelief(heights: HTMLImageElement | null): void {
    const gl = this.gl;
    const terrain = this.terrain();
    if (terrain === null) return;
    const tex = gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    if (heights !== null) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, heights);
    } else {
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.R8,
        1,
        1,
        0,
        gl.RED,
        gl.UNSIGNED_BYTE,
        new Uint8Array([0]),
      );
    }
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, terrain);
    const S = GLOBE_SHADERS;
    const bake = new GlobeProgram(gl, S.quadVert, S.reliefBake, "relief");
    gl.disable(gl.BLEND);
    toTarget(gl, this.relief, () => {
      bake.use({
        uAltitude: 0,
        uTerrain: 1,
        uSize: [this.relief.w, this.relief.h],
      });
      this.fill();
    });
    bake.dispose();
    gl.deleteTexture(tex);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.relief.tex);
    gl.generateMipmap(gl.TEXTURE_2D);
  }

  private fill(): void {
    const gl = this.gl;
    gl.bindVertexArray(this.quad);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    gl.bindVertexArray(null);
  }

  // --------------------------------------------------------------- each frame

  /** Seconds since the renderer started. */
  private now(): number {
    return (performance.now() - this.start) / 1000;
  }

  /** Once a tick, whatever shows: missiles are followed from their launch. */
  tick(units: ReadonlyMap<number, UnitState>): void {
    this.war.tick(units, this.now());
  }

  /** The flat map has just been drawn too, over the lights' texture. */
  lightsLost(): void {
    this.lights = null;
  }

  /** Draws the map on the skin again, if it is time. Not to the screen. */
  refresh(scene: GlobeScene, painter: GlobePainter): void {
    const gl = this.gl;
    const now = this.now();
    const waited = now - this.skinAt;
    if (waited > STRIP_EVERY_S) {
      this.skinAt = now;
      // Back after a while: all of it at once, and then strip by strip.
      const stale = waited > STALE_S;
      if (stale) this.strip = 0;
      const w = this.skin.w / STRIPS;
      gl.enable(gl.SCISSOR_TEST);
      if (stale) gl.scissor(0, 0, this.skin.w, this.skin.h);
      else gl.scissor(Math.floor(this.strip * w), 0, Math.ceil(w), this.skin.h);
      toTarget(gl, this.skin, () =>
        painter.skin(this.wholeMap, this.skin.w, this.skin.h),
      );
      gl.disable(gl.SCISSOR_TEST);
      this.strip = (this.strip + 1) % STRIPS;
      if (stale || this.strip === 0) {
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, this.skin.tex);
        gl.generateMipmap(gl.TEXTURE_2D);
        this.lights = null;
      }
    }
    if (scene.sun.mode !== "off" && this.lights === null) {
      this.lights = painter.lights(this.wholeMap, this.skin.w, this.skin.h);
    }
    if (scene.pose.clouds > 0 && now - this.cloudsAt > CLOUDS_EVERY_S) {
      this.cloudsAt = now;
      this.bakeClouds(scene, now);
    }
  }

  private bakeClouds(scene: GlobeScene, now: number): void {
    const gl = this.gl;
    const { home } = scene;
    // Nowhere yet: the clearing goes to the far south.
    let place: Vec = [0, -1, 0];
    if (home !== null) {
      const at = sheetAngles(home.x / this.mapW, home.y / this.mapH, 1);
      place = onBall(at.lon, at.lat);
    }
    gl.disable(gl.BLEND);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.relief.tex);
    toTarget(gl, this.cloudPicture, () => {
      this.cloudsBake.use({
        uRelief: 1,
        uTime: now + 40,
        uSize: [CLOUD_W, CLOUD_H],
        uHome: place,
      });
      this.fill();
    });
  }

  /** Where the light comes from: on the ball, and as the viewer sees it. */
  private light(scene: GlobeScene): { on: Vec; seen: Vec; mode: number } {
    const { sun, pose } = scene;
    if (sun.mode === "sun") {
      const on = onBall(sun.longitude, sun.declination);
      return { on, seen: facing(pose, on), mode: 1 };
    }
    const seen = LAMP;
    return {
      on: fromView(pose, seen),
      seen,
      mode: sun.mode === "night" ? 2 : 0,
    };
  }

  /** To the screen, over the flat map while the sheet is not solid yet. */
  draw(scene: GlobeScene): void {
    const gl = this.gl;
    const { pose, viewW, viewH } = scene;
    const now = this.now();
    const style = STYLE[scene.style];
    const light = this.light(scene);
    // Coarser where the screen's own pixels are fine.
    const pixel = Math.max(1, Math.round(scene.perCss * 1.5));
    const slices = SLICES[scene.level];
    const sheet: Uniforms = {
      uCurl: pose.k,
      uTurn: [pose.spin, pose.tilt],
      uScale: pose.scale,
      uView: [viewW, viewH],
      uCentre: [pose.x, -pose.y],
      uSun: light.on,
      uSunView: light.seen,
      uSunMode: light.mode,
      uTime: now % 3600,
      uStyle: style,
      uPixel: pixel,
      uRelief: 1,
      uClouds: 3,
      uFine: scene.level === "full" ? 1 : 0,
    };

    gl.disable(gl.BLEND);
    if (pose.space > 0) this.drawSky(scene, light.seen, style, pixel, now);
    else if (pose.sheet >= 1) {
      gl.clearColor(...scene.flatBg, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }

    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.clearDepth(1);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    const bind = (unit: number, tex: WebGLTexture) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, tex);
    };
    bind(1, this.relief.tex);
    bind(2, this.lights ?? this.noLights);
    bind(3, this.cloudPicture.tex);
    bind(0, this.skin.tex);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    if (pose.sheet < 1) gl.enable(gl.BLEND);
    this.ball.use(sheet, {
      uSkin: 0,
      uLights: 2,
      uLift: 0,
      uRise: RISE * Math.min(1, pose.k * 1.2),
      // Their shadow goes first: they leave the ground behind.
      uCloudy: pose.clouds / pose.swell ** 6,
      uSeam: pose.seam,
      uSolid: pose.sheet,
      uNight: scene.flatNight ? 1 : 0,
    });
    this.drawMesh(this.sheet);

    gl.enable(gl.BLEND);
    // Nothing above the ground hides anything else that is.
    gl.depthMask(false);
    if (pose.clouds > 0) {
      gl.enable(gl.CULL_FACE);
      gl.cullFace(gl.BACK);
      const { swell } = pose;
      this.clouds.use(sheet, {
        uRise: 0,
        uCloudy: pose.clouds,
        uScale: pose.scale * swell,
        uCentre: [pose.x * swell, -pose.y * swell],
      });
      slices.forEach((thick, i) => {
        this.clouds.set({
          uThick: thick,
          uHigh: i / (slices.length - 1),
          uLift:
            CLOUD_LIFT + (i * CLOUD_STEP * 3) / Math.max(1, slices.length - 1),
        });
        this.drawMesh(this.cloudSheet);
      });
      gl.disable(gl.CULL_FACE);
    }
    const radius = pose.scale * LIMB;
    this.war.draw(
      scene.war,
      sheet,
      {
        style,
        shown: pose.names,
        perTile:
          (pose.scale * 2 * Math.PI) /
          (this.mapW * (1 - 2 * EDGE)) /
          scene.perCss,
        pixel,
      },
      now,
    );
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(true);
    if (radius > 0) this.names.draw(scene.names, sheet, pose.names, now);
    if (pose.plunge !== null) this.drawPlunge(pose.plunge, sheet, light);
  }

  /** The clouds that rush past during a dive, lit as the place aimed at. */
  private drawPlunge(
    plunge: Plunge,
    sheet: Uniforms,
    light: { on: Vec; mode: number },
  ): void {
    let day = light.mode === 0 ? 1 : 0;
    if (light.mode === 1) {
      const { lon, lat } = sheetAngles(plunge.u, plunge.v, 1);
      const up = onBall(lon, lat);
      const height = up.reduce((sum, x, i) => sum + x * light.on[i], 0);
      day = Math.max(0, Math.min(1, (height + 0.2) / 0.4));
    }
    this.plunge.use(sheet, {
      uPlunge: plunge.through,
      uSeed: plunge.seed,
      uDay: day,
    });
    this.fill();
  }

  private drawMesh(mesh: Mesh): void {
    const gl = this.gl;
    gl.bindVertexArray(mesh.vao);
    gl.drawElements(gl.TRIANGLES, mesh.count, gl.UNSIGNED_SHORT, 0);
    gl.bindVertexArray(null);
  }

  /**
   * Beside the ball, where a far light shows: past its edge on the side it
   * comes from, further out as it comes round to the viewer.
   */
  private beside(
    seen: Vec,
    ball: { x: number; y: number; radius: number },
    near: number,
    far: number,
  ): [number, number] {
    const across = Math.hypot(seen[0], seen[1]) || 1;
    const away = ball.radius * (near + far * Math.max(0, seen[2]));
    return [
      ball.x + (seen[0] / across) * away,
      ball.y + (seen[1] / across) * away * 0.82,
    ];
  }

  private drawSky(
    scene: GlobeScene,
    sunSeen: Vec,
    style: number,
    pixel: number,
    now: number,
  ): void {
    const gl = this.gl;
    const { pose, viewW, viewH, sun } = scene;
    const w = Math.ceil(viewW / pixel);
    const h = Math.ceil(viewH / pixel);
    if (this.sky.w !== w || this.sky.h !== h) {
      this.resize(this.sky, w, h, gl.RGBA8);
      this.skyOf = "";
    }
    const of = [pose.k, pose.spin, pose.tilt, pose.space, style]
      .map((n) => n.toFixed(4))
      .join();
    if (of !== this.skyOf || now - this.skyAt > SKY_EVERY_S) {
      this.skyOf = of;
      this.skyAt = now;
      // While it closes, the ring of air waits: the ball is not round yet.
      const ball = {
        x: pose.x / pixel,
        y: -pose.y / pixel,
        radius: (pose.scale * LIMB) / pixel,
      };
      const size = h / 450;
      const sunAt = this.beside(sunSeen, ball, 1.36, 1.05);
      const moonOn =
        sun.mode === "sun"
          ? onBall(sun.longitude + MOON_BEHIND, MOON_LAT)
          : fromView(
              { spin: pose.spin * 0.3, tilt: pose.tilt * 0.3 },
              [0.8, 0.45, 0.2],
            );
      const moonAt = this.beside(facing(pose, moonOn), ball, 1.5, 0.75);
      toTarget(gl, this.sky, () => {
        this.space.use({
          uView: [w, h],
          uCentre: [ball.x, ball.y],
          uBall: ball.radius,
          uPan: [pose.spin * ball.radius * 0.6, pose.tilt * ball.radius * 0.6],
          uTime: now % 3600,
          uStyle: style,
          uSunView: sunSeen,
          // At night everywhere, only the moon is up.
          uSun: [...sunAt, sun.mode === "night" ? 0 : 13 * size],
          uMoon: [...moonAt, 17 * size],
          uAir: pose.air,
          uSpace: pose.space,
          uFlat: scene.flatBg,
        });
        this.fill();
      });
    }
    gl.viewport(0, 0, viewW, viewH);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.sky.tex);
    this.enlarge.use({ uSky: 0, uPixel: pixel });
    this.fill();
  }

  dispose(): void {
    this.disposed = true;
    const gl = this.gl;
    for (const p of [
      this.ball,
      this.clouds,
      this.cloudsBake,
      this.space,
      this.enlarge,
      this.plunge,
    ]) {
      p.dispose();
    }
    this.names.dispose();
    this.war.dispose();
    for (const m of [this.sheet, this.cloudSheet]) {
      gl.deleteVertexArray(m.vao);
      for (const b of m.buffers) gl.deleteBuffer(b);
    }
    gl.deleteVertexArray(this.quad);
    for (const t of [this.skin, this.relief, this.cloudPicture, this.sky]) {
      gl.deleteFramebuffer(t.fbo);
      gl.deleteTexture(t.tex);
    }
    gl.deleteTexture(this.noLights);
  }
}
