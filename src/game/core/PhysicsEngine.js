// Adapted from https://github.com/mrdoob/three.js/blob/master/examples/physics_rapier_basic.html

import * as THREE from 'three';
import { RapierPhysics } from 'three/addons/physics/RapierPhysics.js';

class PhysicsEngine {

    constructor(scene = null) {
        if (scene && !scene.isScene) {
            throw new TypeError("The scene parameter must be a THREE.Scene.");
        }
        this.scene = scene;
        this.physics = null;
        this.world = null;
        this.RAPIER = null;
        this.stepListeners = null;
    }

    /**
     * Initializes the physics enigine and adds the scene
     */
    async init() {
        this.physics = await RapierPhysics();
        this.world = this.physics.world;
        this.RAPIER = this.physics.RAPIER;

        // Add scene to the physics world
        if (this.scene) {
            this.physics.addScene(this.scene);
        }
    }

    addScene(scene) {
        if (!scene || !scene.isScene) {
            throw new TypeError("The scene parameter must be a THREE.Scene.");
        }

        this.scene = scene;
        if (!this.physics) return;

        this.scene.updateMatrixWorld(true);
        const planeMeshes = [];

        this.scene.traverse((child) => {
            if (child.isMesh && child.userData.physics && child.geometry?.type === "PlaneGeometry") {
                this.#addPlaneCollider(child);
                planeMeshes.push({ mesh: child, physics: child.userData.physics });
                delete child.userData.physics; // Prevent RapierPhysics.addScene() from logging an error
            }
        });

        this.physics.addScene(this.scene);

        for (const { mesh, physics } of planeMeshes) {
            mesh.userData.physics = physics;
        }
    }

    addStepListener(listener) {
        if (!this.world) throw new Error("Initialize physics before adding a step listener.");
        if (!this.stepListeners) {
            this.stepListeners = new Set();
            const step = this.world.step.bind(this.world);
            this.world.step = (...args) => {
                step(...args);
                for (const callback of this.stepListeners) callback();
            };
        }
        this.stepListeners.add(listener);
        return () => this.stepListeners.delete(listener);
    }

    /**
    * Adds the given mesh to this physics simulation..
    * 
    * @param {THREE.Mesh} mesh - The mesh to add.
    * @param {number} mass - The mass in kg of the mesh.
    * @param {number} restitution - The restitution of the mesh, usually from 0 to 1. Represents how "bouncy" objects are when they collide with each other.
    */
    addMesh(mesh, mass, restitution = 0) {
        if (mesh.geometry?.type === "PlaneGeometry") {
            mesh.updateMatrixWorld(true);
            mesh.userData.physics = { mass, restitution };
            this.#addPlaneCollider(mesh);
            return;
        }
        this.physics.addMesh(mesh, mass, restitution);
    }

    /**
     * Removes the given mesh from this physics simulation.
     * 
     * @param {THREE.Mesh} mesh - The mesh to remove.
     */
    removeMesh(mesh) {
        this.physics.removeMesh(mesh);
    }

    #addPlaneCollider(mesh) {
        const { width = 1, height = 1 } = mesh.geometry.parameters;
        const pos = new THREE.Vector3();
        const quat = new THREE.Quaternion();
        const scale = new THREE.Vector3();

        mesh.getWorldPosition(pos);
        mesh.getWorldQuaternion(quat);
        mesh.getWorldScale(scale);

        const colliderDesc = this.RAPIER.ColliderDesc
            .cuboid((width * scale.x) / 2, (height * scale.y) / 2, 0.05)
            .setTranslation(pos.x, pos.y, pos.z)
            .setRotation({ x: quat.x, y: quat.y, z: quat.z, w: quat.w })
            .setRestitution(mesh.userData.physics?.restitution ?? 0);

        mesh.userData.collider = this.world.createCollider(colliderDesc);
    }
}

export default PhysicsEngine;