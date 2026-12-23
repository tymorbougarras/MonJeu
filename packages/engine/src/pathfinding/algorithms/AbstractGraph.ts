import { GameMap, TileRef } from "@sovnation/engine-api/game/GameMap";
import { DebugSpan } from "../../utilities/DebugSpan";
import { ConnectedComponents } from "./ConnectedComponents";

export interface AbstractNode {
  id: number;
  x: number;
  y: number;
  tile: TileRef;
  componentId: number;
}

export interface AbstractEdge {
  id: number;
  nodeA: number; // Lower node ID (canonical order: nodeA < nodeB)
  nodeB: number; // Higher node ID
  cost: number;
  clusterX: number;
  clusterY: number;
}

export interface Cluster {
  x: number;
  y: number;
  nodeIds: number[];
}

export class AbstractGraph {
  // Nodes (array indexed by id)
  private readonly _nodes: AbstractNode[] = [];

  // Edges (bidirectional, stored once)
  private readonly _edges: AbstractEdge[] = [];
  private readonly _nodeEdgeIds: number[][] = []; // nodeId → edge IDs

  // Clusters (array indexed by clusterKey)
  private readonly _clusters: Cluster[] = [];

  // Path cache indexed by edge.id (shared across all users)
  private _pathCache: (TileRef[] | null)[] = [];

  // Water components for componentId lookup
  private _waterComponents: ConnectedComponents | null = null;

  constructor(
    readonly clusterSize: number,
    readonly clustersX: number,
    readonly clustersY: number,
  ) {}

  getNode(id: number): AbstractNode | undefined {
    return this._nodes[id];
  }

  getAllNodes(): readonly AbstractNode[] {
    return this._nodes;
  }

  get nodeCount(): number {
    return this._nodes.length;
  }

  getEdge(id: number): AbstractEdge | undefined {
    return this._edges[id];
  }

  getNodeEdges(nodeId: number): AbstractEdge[] {
    const edgeIds = this._nodeEdgeIds[nodeId];
    if (!edgeIds) return [];
    const edges: AbstractEdge[] = [];
    for (let i = 0; i < edgeIds.length; i++) {
      const e = this._edges[edgeIds[i]];
      if (e) edges.push(e);
    }
    return edges;
  }

  getEdgeBetween(nodeA: number, nodeB: number): AbstractEdge | undefined {
    const edgeIds = this._nodeEdgeIds[nodeA];
    if (!edgeIds) return undefined;

    for (const edgeId of edgeIds) {
      const edge = this._edges[edgeId];
      if (edge.nodeA === nodeB || edge.nodeB === nodeB) {
        return edge;
      }
    }
    return undefined;
  }

  getOtherNode(edge: AbstractEdge, nodeId: number): number {
    return edge.nodeA === nodeId ? edge.nodeB : edge.nodeA;
  }

  getAllEdges(): readonly AbstractEdge[] {
    return this._edges;
  }

  get edgeCount(): number {
    return this._edges.length;
  }

  /**
   * Get cached path for edge in specific direction
   * @param edgeId Edge ID
   * @param fromNodeId The starting node of the traversal (determines direction)
   */
  getCachedPath(edgeId: number, fromNodeId: number): TileRef[] | null {
    const edge = this._edges[edgeId];
    if (!edge) return null;
    // Direction: 0 if traversing A→B, 1 if traversing B→A
    const direction = fromNodeId === edge.nodeA ? 0 : 1;
    const cacheIndex = edgeId * 2 + direction;
    return this._pathCache[cacheIndex] ?? null;
  }

  /**
   * Cache path for edge in specific direction
   * @param edgeId Edge ID
   * @param fromNodeId The starting node of the traversal (determines direction)
   * @param path The path tiles
   */
  setCachedPath(edgeId: number, fromNodeId: number, path: TileRef[]): void {
    const edge = this._edges[edgeId];
    if (!edge) return;
    // Direction: 0 if traversing A→B, 1 if traversing B→A
    const direction = fromNodeId === edge.nodeA ? 0 : 1;
    const cacheIndex = edgeId * 2 + direction;
    this._pathCache[cacheIndex] = path;
  }

  _initPathCache(): void {
    // Double the cache size to store both directions
    this._pathCache = new Array(this._edges.length * 2).fill(null);
  }

  setWaterComponents(wc: ConnectedComponents): void {
    this._waterComponents = wc;
  }

  getComponentId(tile: TileRef): number {
    return this._waterComponents?.getComponentId(tile) ?? 0;
  }

  /** Returns the number of water tiles in the given component, or 0 if unknown. */
  getComponentSize(componentId: number): number {
    return this._waterComponents?.getComponentSize(componentId) ?? 0;
  }

  getClusterKey(clusterX: number, clusterY: number): number {
    return clusterY * this.clustersX + clusterX;
  }

  getCluster(clusterX: number, clusterY: number): Cluster | undefined {
    return this._clusters[this.getClusterKey(clusterX, clusterY)];
  }

  getClusterNodes(clusterX: number, clusterY: number): AbstractNode[] {
    const cluster = this.getCluster(clusterX, clusterY);
    if (!cluster) return [];
    return cluster.nodeIds.map((id) => this._nodes[id]);
  }

  getNearbyClusterNodes(clusterX: number, clusterY: number): AbstractNode[] {
    const nodes: AbstractNode[] = [];

    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const cluster = this.getCluster(clusterX + dx, clusterY + dy);
        if (cluster) {
          for (const nodeId of cluster.nodeIds) {
            nodes.push(this._nodes[nodeId]);
          }
        }
      }
    }

    return nodes;
  }

  _addNode(node: AbstractNode): void {
    this._nodes[node.id] = node;
    this._nodeEdgeIds[node.id] = [];
  }

  _addEdge(edge: AbstractEdge): void {
    this._edges[edge.id] = edge;
    this._nodeEdgeIds[edge.nodeA].push(edge.id);
    this._nodeEdgeIds[edge.nodeB].push(edge.id);
  }

  // Renumbers edges by (nodeA, nodeB) so partial and full builds of the same water match
  _sortEdges(): void {
    const edges = this._edges;
    // Node by node: each has only a few.
    const byNode = this._nodeEdgeIds.map((ids, node) => {
      const own: AbstractEdge[] = [];
      for (const id of ids) if (edges[id].nodeA === node) own.push(edges[id]);
      ids.length = 0;
      return own.sort((a, b) => a.nodeB - b.nodeB);
    });
    let id = 0;
    for (const own of byNode) {
      for (const edge of own) {
        edge.id = id;
        edges[id] = edge;
        this._nodeEdgeIds[edge.nodeA].push(id);
        this._nodeEdgeIds[edge.nodeB].push(id);
        id++;
      }
    }
  }

  _setCluster(key: number, cluster: Cluster): void {
    this._clusters[key] = cluster;
  }

  _addNodeToCluster(clusterKey: number, nodeId: number): void {
    if (!this._clusters[clusterKey]) {
      // This shouldn't happen if clusters are pre-created
      return;
    }

    this._clusters[clusterKey].nodeIds.push(nodeId);
  }
}

/** Bit 7 of a terrain byte: land. */
const LAND_BIT = 0x80;

export class AbstractGraphBuilder {
  static readonly CLUSTER_SIZE = 32;

  // Derived immutable state
  private readonly width: number;
  private readonly height: number;
  private readonly clustersX: number;
  private readonly clustersY: number;
  // Direct terrain access, same precedent as ConnectedComponents
  private readonly terrain: Uint8Array | undefined;
  private waterComponents: ConnectedComponents;

  // Build state
  private graph!: AbstractGraph;
  private tileToNode = new Map<TileRef, AbstractNode>();
  private nextNodeId = 0;
  private nextEdgeId = 0;
  /** The next cluster to connect the nodes of. */
  private nextCluster = 0;

  // Partial rebuild state: the clusters where the water changed, or null
  private dirtyClusters: Uint8Array | null = null;

  // A cluster and the tiles around it, for the searches inside it
  private readonly across: number;
  private readonly open: Uint8Array;
  private readonly targets: Int16Array;
  private readonly seen: Uint32Array;
  private readonly dist: Uint16Array;
  private readonly queue: Uint16Array;
  private stamp = 0;

  constructor(
    private readonly map: GameMap,
    private readonly clusterSize: number = AbstractGraphBuilder.CLUSTER_SIZE,
    private readonly oldGraph?: AbstractGraph,
    private readonly dirtyMiniTiles?: Iterable<TileRef>,
    // An already-initialized ConnectedComponents kept up to date by the
    // caller (see WaterManager). Skips the full-map flood fill per build.
    private readonly sharedWaterComponents?: ConnectedComponents,
  ) {
    this.width = map.width();
    this.height = map.height();
    this.clustersX = Math.ceil(this.width / clusterSize);
    this.clustersY = Math.ceil(this.height / clusterSize);
    this.terrain = (map as unknown as { terrain?: Uint8Array }).terrain;
    this.waterComponents =
      sharedWaterComponents ?? new ConnectedComponents(map);
    this.across = clusterSize + 2;
    const cells = this.across * this.across;
    this.open = new Uint8Array(cells);
    this.targets = new Int16Array(cells);
    this.seen = new Uint32Array(cells);
    this.dist = new Uint16Array(cells);
    this.queue = new Uint16Array(cells);
  }

  build(): AbstractGraph {
    DebugSpan.start("AbstractGraphBuilder:build");

    // Find nodes (gateways) at cluster boundaries
    DebugSpan.start("nodes");
    this.findNodes();
    DebugSpan.end();

    // Build edges between nodes in same cluster
    DebugSpan.start("edges");
    this.connect();
    const graph = this.finish();
    DebugSpan.end();

    DebugSpan.set("nodes", () => graph.getAllNodes());
    DebugSpan.set("edges", () => graph.getAllEdges());
    DebugSpan.set("nodesCount", () => graph.nodeCount);
    DebugSpan.set("edgesCount", () => graph.edgeCount);
    DebugSpan.set("clustersCount", () => this.clustersX * this.clustersY);

    DebugSpan.end(); // AbstractGraphBuilder:build

    return graph;
  }

  /** build() in several times: its first part. */
  findNodes(): void {
    this.graph = new AbstractGraph(
      this.clusterSize,
      this.clustersX,
      this.clustersY,
    );

    // Initialize water components (shared ones are maintained by the caller)
    if (!this.sharedWaterComponents) {
      this.waterComponents.initialize();
    }

    // Compute partial rebuild info (which clusters can skip BFS)
    if (this.oldGraph && this.dirtyMiniTiles) {
      this.markDirtyClusters(this.dirtyMiniTiles);
    }

    // Pre-create all clusters
    for (let cy = 0; cy < this.clustersY; cy++) {
      for (let cx = 0; cx < this.clustersX; cx++) {
        const key = this.graph.getClusterKey(cx, cy);
        this.graph._setCluster(key, { x: cx, y: cy, nodeIds: [] });
      }
    }
    for (let cy = 0; cy < this.clustersY; cy++) {
      for (let cx = 0; cx < this.clustersX; cx++) {
        this.processCluster(cx, cy);
      }
    }
  }

  /**
   * Its second part, `share` of it at a time, 1 for all that is left. Whether
   * it is over.
   */
  connect(share = 1): boolean {
    const { clustersX } = this;
    const all = clustersX * this.clustersY;
    const end = Math.min(all, this.nextCluster + Math.ceil(all * share));
    for (; this.nextCluster < end; this.nextCluster++) {
      const cx = this.nextCluster % clustersX;
      const cy = (this.nextCluster - cx) / clustersX;
      const cluster = this.graph.getCluster(cx, cy);
      if (!cluster || cluster.nodeIds.length === 0) continue;
      if (!this.keepConnections(cx, cy)) this.buildClusterConnections(cx, cy);
    }
    return end === all;
  }

  /** Its last part. */
  finish(): AbstractGraph {
    this.graph._sortEdges();

    // Initialize path cache after all edges are built
    this.graph._initPathCache();

    // Store water components for componentId lookups
    this.graph.setWaterComponents(this.waterComponents);
    return this.graph;
  }

  private isWater(tile: TileRef): boolean {
    return this.terrain !== undefined
      ? (this.terrain[tile] & LAND_BIT) === 0
      : this.map.isWater(tile);
  }

  private getOrCreateNode(x: number, y: number): AbstractNode {
    const tile = this.map.ref(x, y);

    const existing = this.tileToNode.get(tile);
    if (existing) {
      return existing;
    }

    const node: AbstractNode = {
      id: this.nextNodeId++,
      x,
      y,
      tile,
      componentId: this.waterComponents.getComponentId(tile),
    };

    this.graph._addNode(node);
    this.tileToNode.set(tile, node);
    return node;
  }

  private addNodeToCluster(
    clusterX: number,
    clusterY: number,
    node: AbstractNode,
  ): void {
    const cluster = this.graph.getCluster(clusterX, clusterY);
    if (!cluster) return;

    // Check for duplicates (node at cluster corner can be found by both edge scans)
    if (!cluster.nodeIds.includes(node.id)) {
      cluster.nodeIds.push(node.id);
    }
  }

  private processCluster(cx: number, cy: number): void {
    const baseX = cx * this.clusterSize;
    const baseY = cy * this.clusterSize;

    // Right edge (vertical boundary to next cluster)
    if (cx < this.clustersX - 1) {
      const edgeX = Math.min(baseX + this.clusterSize - 1, this.width - 1);
      const nodes = this.findNodesOnVerticalEdge(edgeX, baseY);

      for (const node of nodes) {
        this.addNodeToCluster(cx, cy, node);
        this.addNodeToCluster(cx + 1, cy, node);
      }
    }

    // Bottom edge (horizontal boundary to next cluster)
    if (cy < this.clustersY - 1) {
      const edgeY = Math.min(baseY + this.clusterSize - 1, this.height - 1);
      const nodes = this.findNodesOnHorizontalEdge(edgeY, baseX);

      for (const node of nodes) {
        this.addNodeToCluster(cx, cy, node);
        this.addNodeToCluster(cx, cy + 1, node);
      }
    }
  }

  private findNodesOnVerticalEdge(x: number, baseY: number): AbstractNode[] {
    const nodes: AbstractNode[] = [];
    const maxY = Math.min(baseY + this.clusterSize, this.height);

    let spanStart = -1;

    const tryAddNode = (y: number) => {
      if (spanStart === -1) return;

      const spanLength = y - spanStart;
      const midY = spanStart + Math.floor(spanLength / 2);
      spanStart = -1;

      const node = this.getOrCreateNode(x, midY);
      nodes.push(node);
    };

    for (let y = baseY; y < maxY; y++) {
      const tile = y * this.width + x;
      const isEntrance =
        x + 1 < this.width && this.isWater(tile) && this.isWater(tile + 1);

      if (isEntrance) {
        if (spanStart === -1) {
          spanStart = y;
        }
      } else {
        tryAddNode(y);
      }
    }

    tryAddNode(maxY);
    return nodes;
  }

  private findNodesOnHorizontalEdge(y: number, baseX: number): AbstractNode[] {
    const nodes: AbstractNode[] = [];
    const maxX = Math.min(baseX + this.clusterSize, this.width);

    let spanStart = -1;

    const tryAddNode = (x: number) => {
      if (spanStart === -1) return;

      const spanLength = x - spanStart;
      const midX = spanStart + Math.floor(spanLength / 2);
      spanStart = -1;

      const node = this.getOrCreateNode(midX, y);
      nodes.push(node);
    };

    for (let x = baseX; x < maxX; x++) {
      const tile = y * this.width + x;
      const isEntrance =
        y + 1 < this.height &&
        this.isWater(tile) &&
        this.isWater(tile + this.width);

      if (isEntrance) {
        if (spanStart === -1) {
          spanStart = x;
        }
      } else {
        tryAddNode(x);
      }
    }

    tryAddNode(maxX);
    return nodes;
  }

  /**
   * Links the nodes of a cluster by the ways between them inside it: a search
   * from each, over the tiles of the cluster alone. Nodes on the edge of the
   * cluster to its left or above lie one tile outside.
   */
  private buildClusterConnections(cx: number, cy: number): void {
    const nodes = this.graph.getClusterNodes(cx, cy);
    if (nodes.length < 2) return;
    const { across, open, targets, clusterSize } = this;
    const minX = cx * clusterSize;
    const minY = cy * clusterSize;
    if (this.openTiles(minX, minY)) {
      this.linkAcross(nodes, minX, minY, cx, cy);
      return;
    }
    targets.fill(-1);
    const cells = nodes.map(
      ({ x, y }) => (y - minY + 1) * across + (x - minX + 1),
    );
    cells.forEach((cell, i) => {
      open[cell] = 1;
      targets[cell] = i;
    });

    for (let i = 0; i < nodes.length; i++) {
      // Those after it only: ways go both ways.
      let left = 0;
      for (let j = i + 1; j < nodes.length; j++) {
        if (nodes[i].componentId === nodes[j].componentId) left++;
      }
      if (left > 0) this.linkFrom(nodes, i, cells[i], left, cx, cy);
      // Out of the cluster, only a node to reach is open.
      if (nodes[i].x < minX || nodes[i].y < minY) open[cells[i]] = 0;
    }
  }

  /** Marks the water of the cluster that begins there in `open`. Whether
   *  there is nothing else in it. */
  private openTiles(minX: number, minY: number): boolean {
    const { across, open, clusterSize, width } = this;
    const w = Math.min(width - minX, clusterSize);
    const h = Math.min(this.height - minY, clusterSize);
    open.fill(0);
    let wet = 0;
    for (let y = 0; y < h; y++) {
      wet += this.openRow((minY + y) * width + minX, w, (y + 1) * across + 1);
    }
    return wet === w * h;
  }

  private openRow(tile: TileRef, w: number, cell: number): number {
    const { open } = this;
    let wet = 0;
    for (let x = 0; x < w; x++) {
      if (!this.isWater(tile + x)) continue;
      open[cell + x] = 1;
      wet++;
    }
    return wet;
  }

  /** The same on the open sea, where nothing is in the way: nothing to search. */
  private linkAcross(
    nodes: readonly AbstractNode[],
    minX: number,
    minY: number,
    cx: number,
    cy: number,
  ): void {
    for (let i = 0; i < nodes.length; i++) {
      const a = nodes[i];
      for (let j = i + 1; j < nodes.length; j++) {
        const b = nodes[j];
        if (a.componentId !== b.componentId) continue;
        let steps = Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
        // Both outside on the same side: in, along the edge, and out again.
        const outside =
          (a.x < minX && b.x < minX) || (a.y < minY && b.y < minY);
        if (outside && steps > 1) steps += 2;
        this.addOrUpdateEdge(a.id, b.id, steps, cx, cy);
      }
    }
  }

  /** Links node `i`, in the cell `from`, to the `left` nodes after it. */
  private linkFrom(
    nodes: readonly AbstractNode[],
    i: number,
    from: number,
    left: number,
    cx: number,
    cy: number,
  ): void {
    const { across, open, targets, seen, dist, queue } = this;
    const stamp = ++this.stamp;
    const component = nodes[i].componentId;
    let head = 0;
    let tail = 0;
    queue[tail++] = from;
    seen[from] = stamp;
    dist[from] = 0;
    while (head < tail) {
      const at = queue[head++];
      const steps = dist[at] + 1;
      for (let side = 0; side < 4; side++) {
        const cell =
          side < 2 ? at + (side * 2 - 1) * across : at + side * 2 - 5;
        // Above the first row, there is no cell at all.
        if (open[cell] !== 1 || seen[cell] === stamp) continue;
        seen[cell] = stamp;
        dist[cell] = steps;
        queue[tail++] = cell;
        const j = targets[cell];
        if (j <= i || nodes[j].componentId !== component) continue;
        this.addOrUpdateEdge(nodes[i].id, nodes[j].id, steps, cx, cy);
        if (--left === 0) return;
      }
    }
  }

  /**
   * Add or update edge between two nodes.
   * Edges are bidirectional and stored once with canonical order (nodeA < nodeB).
   * If edge exists with higher cost, update it.
   */
  private addOrUpdateEdge(
    nodeIdA: number,
    nodeIdB: number,
    cost: number,
    clusterX: number,
    clusterY: number,
  ): void {
    // A node has a few edges only: no index of them.
    const existingEdge = this.graph.getEdgeBetween(nodeIdA, nodeIdB);
    if (existingEdge) {
      // Update if new cost is cheaper
      if (cost < existingEdge.cost) {
        existingEdge.cost = cost;
        existingEdge.clusterX = clusterX;
        existingEdge.clusterY = clusterY;
      }
      return;
    }

    this.graph._addEdge({
      id: this.nextEdgeId++,
      // Canonical order: lower ID first
      nodeA: Math.min(nodeIdA, nodeIdB),
      nodeB: Math.max(nodeIdA, nodeIdB),
      cost,
      clusterX,
      clusterY,
    });
  }

  /**
   * The clusters that a change of the water at these tiles touches. Its nodes
   * and the ways between them depend on its own tiles and on those right
   * beside it.
   */
  private markDirtyClusters(tiles: Iterable<TileRef>): void {
    const { clusterSize, clustersX, width, height } = this;
    const dirty = new Uint8Array(clustersX * this.clustersY);
    for (const tile of tiles) {
      const x = tile % width;
      const y = (tile - x) / width;
      const x0 = Math.floor(Math.max(0, x - 1) / clusterSize);
      const x1 = Math.floor(Math.min(width - 1, x + 1) / clusterSize);
      const y1 = Math.floor(Math.min(height - 1, y + 1) / clusterSize);
      let cy = Math.floor(Math.max(0, y - 1) / clusterSize);
      for (; cy <= y1; cy++) {
        for (let cx = x0; cx <= x1; cx++) dirty[cy * clustersX + cx] = 1;
      }
    }
    this.dirtyClusters = dirty;
  }

  /**
   * Links the nodes of a cluster where no water changed as they were in the
   * old graph, instead of searching: they are the same, in the same order.
   * False when it can't, and nothing is done.
   */
  private keepConnections(cx: number, cy: number): boolean {
    const dirty = this.dirtyClusters;
    const old = this.oldGraph;
    if (dirty === null || old === undefined) return false;
    if (dirty[cy * this.clustersX + cx] !== 0) return false;
    const now = this.graph.getClusterNodes(cx, cy);
    const before = old.getClusterNodes(cx, cy);
    if (
      before.length !== now.length ||
      before.some((node, i) => node.tile !== now[i].tile)
    ) {
      return false;
    }
    const kept: [number, number, AbstractEdge][] = [];
    for (let i = 0; i < now.length; i++) {
      for (let j = i + 1; j < now.length; j++) {
        if (now[i].componentId !== now[j].componentId) continue;
        const edge = old.getEdgeBetween(before[i].id, before[j].id);
        if (edge === undefined) continue;
        // Two nodes may be linked through either of the clusters they share,
        // the shorter way. That one changed: the way through here isn't known.
        if (dirty[edge.clusterY * this.clustersX + edge.clusterX] !== 0) {
          return false;
        }
        kept.push([now[i].id, now[j].id, edge]);
      }
    }
    for (const [a, b, edge] of kept) {
      // Keep the cluster the way was found in: it is searched there again.
      this.addOrUpdateEdge(a, b, edge.cost, edge.clusterX, edge.clusterY);
    }
    return true;
  }
}
