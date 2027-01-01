/**
 * Component resolution utilities
 * Handles component/instance relationships and property resolution
 */

/**
 * Create component resolver helpers
 * @param {Map} nodeById - Node lookup map
 * @param {Map} componentById - Component lookup map
 * @returns {Object} Component resolver functions
 */
export function createComponentResolver(nodeById, componentById) {
  return {
    /**
     * Get component definition by ID
     */
    getComponent(componentId) {
      return componentById.get(componentId) || null;
    },

    /**
     * Check if node is a component
     */
    isComponent(nodeId) {
      const node = nodeById.get(nodeId);
      return node?.type === 'COMPONENT';
    },

    /**
     * Check if node is an instance
     */
    isInstance(nodeId) {
      const node = nodeById.get(nodeId);
      return node?.type === 'INSTANCE';
    },

    /**
     * Get component for an instance
     */
    getComponentForInstance(instanceId) {
      const instance = nodeById.get(instanceId);
      if (!instance || instance.type !== 'INSTANCE') {
        return null;
      }
      return componentById.get(instance.componentId) || null;
    },

    /**
     * Get all instances of a component
     */
    getInstancesOfComponent(componentId) {
      const instances = [];
      for (const node of nodeById.values()) {
        if (node.type === 'INSTANCE' && node.componentId === componentId) {
          instances.push(node);
        }
      }
      return instances;
    },

    /**
     * Check if node is a component set
     */
    isComponentSet(nodeId) {
      const node = nodeById.get(nodeId);
      return node?.type === 'COMPONENT_SET';
    },

    /**
     * Get variants in a component set
     */
    getComponentSetVariants(componentSetId) {
      const variants = [];
      for (const node of nodeById.values()) {
        if (node.type === 'COMPONENT' && node.parentId === componentSetId) {
          variants.push(node);
        }
      }
      return variants;
    },

    /**
     * Get component properties
     */
    getComponentProperties(componentId) {
      const component = componentById.get(componentId);
      return component?.componentPropertyDefinitions || {};
    },

    /**
     * Get instance overrides
     */
    getInstanceOverrides(instanceId) {
      const instance = nodeById.get(instanceId);
      return instance?.overrides || {};
    },

    /**
     * Check if instance has overrides
     */
    hasOverrides(instanceId) {
      const instance = nodeById.get(instanceId);
      const overrides = instance?.overrides || {};
      return Object.keys(overrides).length > 0;
    },

    /**
     * Get main component from a variant
     */
    getMainComponent(variantId) {
      const variant = nodeById.get(variantId);
      if (!variant || variant.type !== 'COMPONENT') {
        return null;
      }

      // If it has a parent component set, return the set
      if (variant.parentId) {
        const parent = nodeById.get(variant.parentId);
        if (parent?.type === 'COMPONENT_SET') {
          return parent;
        }
      }

      return variant;
    },

    /**
     * Resolve component key for a node
     */
    getComponentKey(nodeId) {
      const node = nodeById.get(nodeId);
      if (!node) return null;

      if (node.type === 'COMPONENT') {
        return node.componentKey || node.id;
      }

      if (node.type === 'INSTANCE') {
        return node.componentId;
      }

      return null;
    },

    /**
     * Check if two nodes share the same component
     */
    sharesSameComponent(nodeId1, nodeId2) {
      const key1 = this.getComponentKey(nodeId1);
      const key2 = this.getComponentKey(nodeId2);
      return key1 && key2 && key1 === key2;
    },

    /**
     * Get all components in document
     */
    getAllComponents() {
      const components = [];
      for (const node of nodeById.values()) {
        if (node.type === 'COMPONENT') {
          components.push(node);
        }
      }
      return components;
    },

    /**
     * Get all component sets in document
     */
    getAllComponentSets() {
      const sets = [];
      for (const node of nodeById.values()) {
        if (node.type === 'COMPONENT_SET') {
          sets.push(node);
        }
      }
      return sets;
    },

    /**
     * Get all instances in document
     */
    getAllInstances() {
      const instances = [];
      for (const node of nodeById.values()) {
        if (node.type === 'INSTANCE') {
          instances.push(node);
        }
      }
      return instances;
    }
  };
}

/**
 * Component property helpers
 */
export const ComponentProps = {
  /**
   * Get property type
   */
  getPropertyType(propertyDef) {
    return propertyDef?.type || 'TEXT';
  },

  /**
   * Get property default value
   */
  getPropertyDefault(propertyDef) {
    return propertyDef?.defaultValue;
  },

  /**
   * Check if property is variant
   */
  isVariantProperty(propertyDef) {
    return propertyDef?.type === 'VARIANT';
  },

  /**
   * Get variant options
   */
  getVariantOptions(propertyDef) {
    return propertyDef?.variantOptions || [];
  }
};
