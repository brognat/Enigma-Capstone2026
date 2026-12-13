import * as THREE from "three";

const PICKUP_DISTANCE = 1.3;

export default class RiverMaterials {
  constructor(scene, prompts) {
    this.scene = scene;
    this.prompts = prompts;
    this.items = [];
    this.carried = new Map();
  }

  register(object, label) {
    object.updateWorldMatrix(true, true);
    this.items.push({ object, label, bounds: new THREE.Box3().setFromObject(object), heldBy: null });
  }

  nearest(player) {
    const position = player.mesh.position;
    let nearest = null;
    let nearestDistance = PICKUP_DISTANCE;
    for (const item of this.items) {
      if (item.heldBy) continue;
      const { min, max } = item.bounds;
      const dx = Math.max(min.x - position.x, 0, position.x - max.x);
      const dz = Math.max(min.z - position.z, 0, position.z - max.z);
      const distance = Math.hypot(dx, dz);
      if (distance <= nearestDistance) {
        nearest = item;
        nearestDistance = distance;
      }
    }
    return nearest;
  }

  nearby(player, label) {
    const position = player.mesh.position;
    return this.items.filter(item => {
      if (item.heldBy || item.label !== label) return false;
      const { min, max } = item.bounds;
      const dx = Math.max(min.x - position.x, 0, position.x - max.x);
      const dz = Math.max(min.z - position.z, 0, position.z - max.z);
      return Math.hypot(dx, dz) <= PICKUP_DISTANCE;
    }).sort((a, b) => {
      const distance = item => {
        const x = (item.bounds.min.x + item.bounds.max.x) / 2 - position.x;
        const z = (item.bounds.min.z + item.bounds.max.z) / 2 - position.z;
        return x * x + z * z;
      };
      return distance(a) - distance(b);
    });
  }

  interact(player) {
    const held = this.carried.get(player);
    if (held) {
      this.scene.attach(held.object);
      const position = player.mesh.position;
      held.object.position.x = THREE.MathUtils.clamp(position.x, -17, 17);
      held.object.position.z = THREE.MathUtils.clamp(position.z + (position.z > 11 ? -1.5 : 1.5), -13, 13);
      held.object.updateWorldMatrix(true, true);
      const bounds = new THREE.Box3().setFromObject(held.object);
      held.object.position.y -= bounds.min.y;
      held.bounds.setFromObject(held.object);
      held.heldBy = null;
      this.carried.delete(player);
      return;
    }

    const item = this.nearest(player);
    if (item) this.pickUp(player, item);
  }

  pickUp(player, item) {
    player.mesh.attach(item.object);
    item.object.position.set(0, 0.2, 1.1);
    item.object.visible = true;
    item.heldBy = player;
    this.carried.set(player, item);
  }

  updatePrompts(players) {
    players.forEach((player, index) => {
      const held = this.carried.get(player);
      const item = held || this.nearest(player);
      const prompt = this.prompts[index];
      const text = item
        ? `Player ${index + 1}: Press ${index === 0 ? "E" : "M"} to ${held ? "drop" : "pick up"} ${item.label}`
        : "";
      if (prompt.textContent !== text) prompt.textContent = text;
      prompt.hidden = !text;
    });
  }
}
