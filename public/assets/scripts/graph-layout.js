// A preset layout for the relationship workspace. Compute coordinates only on
// the first position request, when Cytoscape has mounted and loaded its data.
(() => {
  const TAU = Math.PI * 2;
  const PADDING = 70;
  const compare = (a, b) => a < b ? -1 : a > b ? 1 : 0;
  const byType = (a, b) => compare(a.type, b.type) || compare(a.label, b.label) || compare(a.id, b.id);

  function network(elements, ownerId) {
    const nodes = new Map();
    elements.nodes().forEach(node => {
      if (!node.visible()) return;
      const data = node.data();
      nodes.set(node.id(), {
        id: node.id(),
        type: String(data.typeLabel || data.ontology?.name || data.typeId || data.type || data.classLabel || ''),
        label: String(data.label_zh || data.label || data.name || ''),
        links: new Set(),
      });
    });
    elements.edges().forEach(edge => {
      if (!edge.visible()) return;
      const source = nodes.get(edge.data('source'));
      const target = nodes.get(edge.data('target'));
      if (!source || !target || source === target) return;
      source.links.add(target);
      target.links.add(source);
    });
    const id = String(ownerId || '');
    const shortId = id.replace(/^entity\//, '');
    let root = nodes.get(id) || nodes.get(shortId) || nodes.get('entity/' + shortId);
    if (!root) {
      // Count distinct neighbours so multiple properties don't skew the centre.
      for (const node of nodes.values()) {
        if (!root || node.links.size > root.links.size ||
            (node.links.size === root.links.size && byType(node, root) < 0)) root = node;
      }
    }
    return { root, nodes };
  }

  // Arrange siblings around the ray through their parent. The cut in the
  // circle goes in the largest empty sector, so branches can cross angle zero.
  function branchAngles(ring, step) {
    const count = ring.length;
    let gap = 0, start = 0;
    for (let i = 0; i < count; i++) {
      const next = ring[(i + 1) % count].parent.angle + (i === count - 1 ? TAU : 0);
      const space = next - ring[i].parent.angle;
      if (space > gap) {
        gap = space;
        start = (i + 1) % count;
      }
    }
    const lower = ring[start].parent.angle - gap / 2 + step / 2;
    let cursor = lower;
    for (let i = 0; i < count;) {
      const parent = ring[(start + i) % count].parent;
      let end = i + 1;
      while (end < count && ring[(start + end) % count].parent === parent) end++;
      const axis = parent.angle + (start + i >= count ? TAU : 0);
      const ideal = axis - (end - i - 1) * step / 2;
      const limit = lower + TAU - (count - i) * step;
      cursor = Math.max(cursor, Math.min(ideal, limit));
      while (i < end) {
        ring[(start + i) % count].angle = (cursor + TAU) % TAU;
        i++;
        cursor += step;
      }
    }
  }

  function coordinates(cy, elements, ownerId) {
    const { root, nodes } = network(elements, ownerId);
    const positions = new Map();
    if (!root) return positions;
    const width = cy.width() > 1 ? cy.width() : 960;
    const height = cy.height() > 1 ? cy.height() : 600;
    const x = width / 2, y = height / 2;
    positions.set(root.id, { x, y });

    const aspect = Math.min(2.45, Math.max(0.56, (width - 2 * PADDING - 112) /
      Math.max(180, height - 2 * PADDING - 80)));
    // Normalise x by the ellipse aspect ratio. One label-box diagonal in
    // this space guarantees separation both within a ring and across rings.
    const separation = Math.hypot(116 / aspect, 84);
    let radius = 0;
    function arrange(layer, branches) {
      for (let i = 0; i < layer.length;) {
        if (!radius) {
          const firstCount = Math.min(layer.length, 16);
          const minRadius = separation / (2 * Math.sin(Math.PI / Math.max(2, firstCount)));
          radius = Math.max(minRadius, separation + 20, Math.min(244, y - PADDING - 40));
          if (firstCount === 1) radius = Math.min(radius, 260 / aspect);
        } else {
          radius += separation + 12;
        }
        const step = 2 * Math.asin(separation / (2 * radius));
        const capacity = Math.floor(TAU / step + 1e-8);
        const ring = layer.slice(i, i + capacity);
        if (branches) {
          branchAngles(ring, step);
        } else {
          // Leave a gap directly below the centre for its caption.
          ring.forEach((node, index) => {
            node.angle = ring.length === 1 ? 0 : (Math.PI / 2 + TAU * (index + 0.5) / ring.length) % TAU;
          });
        }
        for (const node of ring) {
          positions.set(node.id, {
            x: x + radius * aspect * Math.cos(node.angle),
            y: y + radius * Math.sin(node.angle),
          });
        }
        i += ring.length;
      }
    }

    // Breadth-first, treating links in both directions alike. A shared child
    // is assigned to one deterministic parent on the nearest preceding ring.
    const unseen = new Set(nodes.values());
    unseen.delete(root);
    let parents = [root];
    while (parents.length && unseen.size) {
      const layer = [];
      for (const parent of parents) {
        for (const child of parent.links) {
          if (!unseen.delete(child)) continue;
          child.parent = parent;
          layer.push(child);
        }
      }
      layer.sort((a, b) => (a.parent.angle ?? 0) - (b.parent.angle ?? 0) || byType(a, b));
      arrange(layer, parents[0] !== root);
      parents = layer;
    }
    if (unseen.size) arrange([...unseen].sort(byType), false);
    return positions;
  }

  function options(extra, ownerId) {
    let positions;
    return {
      fit: true,
      padding: PADDING,
      animate: false,
      animationDuration: 340,
      animationEasing: 'ease-out-cubic',
      ...extra,
      name: 'preset',
      positions(node) {
        const cy = node.cy();
        positions ??= coordinates(cy, this?.eles || cy, ownerId);
        return positions.get(node.id()) || node.position();
      },
    };
  }

  window.kbGraphLayout = { options };
})();
