type Doc = Record<string, any>;
const idOf = (node: Doc) => String(node.sqlite_id || node.id || '').replace(/^entity\//, '');

/** Aggregate graph paths without losing parallel predicates or edge direction. */
export function buildRelationInsights(center: Doc, paths: Doc[], format: (node: Doc) => Doc, truncated = false) {
  const centerId = idOf(center), direct = new Map<string, Doc>();
  const incomingRelations: Doc[] = [], neighbors = new Map<string, Doc>(), edgeIds = new Set<string>();
  const step = (edge: Doc, from: Doc, to: Doc) => ({ id: String(edge.sqlite_id || edge._key),
    source: String(edge.source_id || idOf(edge._from === from._id ? from : to)).replace(/^entity\//, ''),
    target: String(edge.target_id || idOf(edge._to === to._id ? to : from)).replace(/^entity\//, ''),
    propertyId: edge.property_id, propertyName: edge.property_name || edge.property_id || '关联',
    direction: edge._from === from._id ? 'outgoing' : 'incoming' });
  for (const path of paths) {
    if (path.edges?.length !== 1 || path.vertices?.length !== 2) continue;
    const other = path.vertices[1], otherId = idOf(other), edge = path.edges[0];
    if (!otherId || otherId === centerId) continue;
    const identity = edge._key || `${edge.sqlite_id}:${edge._from}:${edge._to}`;
    if (edgeIds.has(identity)) continue;
    edgeIds.add(identity);
    const relation = step(edge, path.vertices[0], other);
    if (!direct.has(otherId)) direct.set(otherId, { node: format(other), relations: [] });
    direct.get(otherId)!.relations.push(relation);
    const legacyEdge = { id: `${edge.sqlite_id}:${edge.target_id}`, source: relation.source, target: relation.target,
      type: relation.propertyId, label: relation.propertyName, isAttribute: true };
    neighbors.set(otherId, { node: format(other), edge: legacyEdge });
    if (relation.direction === 'incoming') incomingRelations.push({ source: format(other), propertyId: relation.propertyId, propertyName: relation.propertyName });
  }
  const directItems = [...direct.values()].sort((a, b) => b.relations.length - a.relations.length || String(a.node.name).localeCompare(String(b.node.name), 'zh-CN'));
  const relations = directItems.flatMap(item => item.relations);
  const recommendations = directItems.map(item => ({
    ...item,
    score: new Set(item.relations.map((relation: Doc) => relation.propertyId)).size,
    sharedConnections: 0,
    pathCount: item.relations.length,
    paths: item.relations.slice(0, 3).map((relation: Doc) => ({ nodes: [format(center), item.node], steps: [relation] })),
    reasons: [...new Set(item.relations.map((relation: Doc) => relation.propertyName))],
    evidenceLabel: '\u76f4\u63a5\u5173\u8054',
  })).sort((a, b) => b.score - a.score || b.pathCount - a.pathCount || String(a.node.name).localeCompare(String(b.node.name), 'zh-CN'));
  return { incomingRelations, neighbors: [...neighbors.values()], relationInsights: {
    direct: directItems, indirect: [], recommendations,
    summary: { entities: direct.size, relations: relations.length, incoming: relations.filter(item => item.direction === 'incoming').length,
      outgoing: relations.filter(item => item.direction === 'outgoing').length, relationTypes: new Set(relations.map(item => item.propertyId)).size,
      discoveries: 0 }, truncated, maxDepth: 1,
  } };
}
