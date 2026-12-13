import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import Maze from "../src/rooms/Maze.js";

function createMaze() {
    class TestMaze extends Maze {
        loadStoneTextures() {}
    }
    return new TestMaze(800, 600);
}

test("maze players spawn clear of the floor collider", () => {
    const maze = createMaze();
    for (const player of [maze.player1, maze.player2]) {
        player.mesh.geometry.computeBoundingBox();
        const bottom = player.mesh.position.y + player.mesh.geometry.boundingBox.min.y;
        // Plane colliders extend 0.05 above the floor, with a 0.01 controller offset.
        assert.ok(bottom >= 0.06, `${player.name} starts inside the floor collider`);
    }
});

test("hallway entrances have no overhead stone ledge", () => {
    const maze = createMaze();
    maze.scene.updateMatrixWorld(true);
    for (const door of maze.doors) {
        const ray = new THREE.Raycaster(
            new THREE.Vector3(door.x, 4.5, -7),
            new THREE.Vector3(0, 0, -1),
            0,
            2,
        );
        assert.equal(ray.intersectObjects(maze.scene.children, true).length, 0, `${door.room} has a ledge`);
    }
});
