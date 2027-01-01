/**
 * Node query utilities
 * Lightweight wrappers for common node access patterns
 * These functions are designed to work with the existing closure-based architecture
 */

/**
 * Create node query helpers bound to a nodeById map
 * @param {Map} nodeById - Node lookup map
 * @returns {Object} Query helper functions
 */
export function createNodeQueries(nodeById) {
  return {
    /**
     * Get node by ID
     */
    getById(nodeId) {
      return nodeById.get(nodeId) || null;
    },

    /**
     * Check if node exists
     */
    exists(nodeId) {
      return nodeById.has(nodeId);
    },

    /**
     * Get multiple nodes by IDs
     */
    getByIds(nodeIds) {
      return nodeIds.map(id => nodeById.get(id)).filter(Boolean);
    },

    /**
     * Find nodes by type
     */
    findByType(type) {
      const results = [];
      for (const node of nodeById.values()) {
        if (node.type === type) {
          results.push(node);
        }
      }
      return results;
    },

    /**
     * Find nodes by name pattern
     */
    findByName(pattern) {
      const query = String(pattern || '').trim().toLowerCase();
      if (!query) return [];

      const results = [];
      for (const node of nodeById.values()) {
        if (String(node?.name || '').toLowerCase().includes(query)) {
          results.push(node);
        }
      }
      return results;
    },

    /**
     * Get node ancestors (parent chain)
     */
    getAncestors(nodeId) {
      const ancestors = [];
      let current = nodeById.get(nodeId);

      while (current?.parentId) {
        current = nodeById.get(current.parentId);
        if (current) {
          ancestors.push(current);
        }
      }

      return ancestors;
    },

    /**
     * Get node parent
     */
    getParent(nodeId) {
      const node = nodeById.get(nodeId);
      return node?.parentId ? nodeById.get(node.parentId) : null;
    },

    /**
     * Check if node is descendant of another
     */
    isDescendantOf(nodeId, ancestorId) {
      let current = nodeById.get(nodeId);

      while (current?.parentId) {
        if (current.parentId === ancestorId) {
          return true;
        }
        current = nodeById.get(current.parentId);
      }

      return false;
    },

    /**
     * Get root node (page) for a node
     */
    getRoot(nodeId) {
      let current = nodeById.get(nodeId);

      while (current?.parentId) {
        const parent = nodeById.get(current.parentId);
        if (!parent) break;
        current = parent;
      }

      return current;
    },

    /**
     * Get node depth in tree
     */
    getDepth(nodeId) {
      let depth = 0;
      let current = nodeById.get(nodeId);

      while (current?.parentId) {
        depth++;
        current = nodeById.get(current.parentId);
      }

      return depth;
    },

    /**
     * Check if node is visible
     */
    isVisible(nodeId) {
      const node = nodeById.get(nodeId);
      return node ? node.visible !== false : false;
    },

    /**
     * Check if node is locked
     */
    isLocked(nodeId) {
      const node = nodeById.get(nodeId);
      return node ? node.locked === true : false;
    },

    /**
     * Get all nodes (iterator)
     */
    *all() {
      for (const node of nodeById.values()) {
        yield node;
      }
    },

    /**
     * Count nodes by type
     */
    countByType(type) {
      let count = 0;
      for (const node of nodeById.values()) {
        if (node.type === type) {
          count++;
        }
      }
      return count;
    },

    /**
     * Get total node count
     */
    count() {
      return nodeById.size;
    }
  };
}

/**
 * Node type predicates
 */
export const NodeTypes = {
  isFrame(node) {
    return node?.type === 'FRAME';
  },

  isGroup(node) {
    return node?.type === 'GROUP';
  },

  isVector(node) {
    return node?.type === 'VECTOR';
  },

  isText(node) {
    return node?.type === 'TEXT';
  },

  isRectangle(node) {
    return node?.type === 'RECTANGLE';
  },

  isEllipse(node) {
    return node?.type === 'ELLIPSE';
  },

  isLine(node) {
    return node?.type === 'LINE';
  },

  isComponent(node) {
    return node?.type === 'COMPONENT';
  },

  isComponentSet(node) {
    return node?.type === 'COMPONENT_SET';
  },

  isInstance(node) {
    return node?.type === 'INSTANCE';
  },

  isBooleanOperation(node) {
    return node?.type === 'BOOLEAN_OPERATION';
  },

  isContainer(node) {
    const type = node?.type;
    return type === 'FRAME' || type === 'GROUP' || type === 'COMPONENT' ||
           type === 'COMPONENT_SET' || type === 'BOOLEAN_OPERATION';
  },

  isShape(node) {
    const type = node?.type;
    return type === 'RECTANGLE' || type === 'ELLIPSE' || type === 'POLYGON' ||
           type === 'STAR' || type === 'VECTOR' || type === 'LINE';
  }
};
