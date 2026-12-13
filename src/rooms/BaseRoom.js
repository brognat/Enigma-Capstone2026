// rooms/BaseRoom.js
import * as THREE from 'three';
import { assetLoader } from '../game/core/AssetLoader.js';

class BaseRoom {
    constructor(canvasWidth, canvasHeight) {
        // Prevent direct instantiation (`new BaseRoom()` will fail)
        if (new.target === BaseRoom) {
            throw new TypeError("Cannot construct BaseRoom instances directly. Extend it instead.");
        }

        // Fail if a subclass forgot to implement required methods
        const requiredMethods = ['build', 'setUpPlayers', 'enablePhysics', 'animate'];
        for (const method of requiredMethods) {
            if (this[method] === BaseRoom.prototype[method]) {
                throw new TypeError(`${new.target.name} must implement the ${method}() method.`);
            }
        }

        // Save in case its needed later
        this.canvasWidth = canvasWidth;
        this.canvasHeight = canvasHeight;

        // Shared state available to all rooms
        this.isActive = false;
        this.physicsEngine = null;
        this.player1 = null;
        this.player2 = null;
        this.controller = null;
        this.speed = 2.5 // Default
        this.pendingInteractables = [];
        this.stoneSurfaces = [];

        this.scene = new THREE.Scene();

        // Basic Camera feel free to change it
        this.camera = new THREE.PerspectiveCamera(60, canvasWidth / canvasHeight, 0.1, 100);
        this.camera.position.set(2, 5, 15);

    }

    // ==========================================
    // SHARED METHODS (Inherited & ready to use)
    // ==========================================

    createStoneMaterial(width, height, type = "wall") {
        const material = new THREE.MeshStandardMaterial({
            color: 0x555555,
            roughness: 0.9,
            side: THREE.DoubleSide,
        });
        this.stoneSurfaces.push({ material, width, height, type });
        return material;
    }

    async loadStoneTextures({
        floorPath = "/textures/Stonewall.png",
        wallPath = "/textures/Stonewalls2.jpg",
        tileWidth = 2.5,
        floorTileHeight = null,
    } = {}) {
        if (this.stoneSurfaces.length === 0) return;

        try {
            const [floorTex, wallTex] = await Promise.all([
                assetLoader.loadTexture(floorPath),
                assetLoader.loadTexture(wallPath),
            ]);

            for (const { material, width, height, type } of this.stoneSurfaces) {
                const baseTex = type === "floor" ? floorTex : wallTex;
                const tex = baseTex.clone();
                tex.wrapS = tex.wrapT = THREE.RepeatWrapping;

                const tileH =
                    type === "floor" && floorTileHeight
                        ? floorTileHeight
                        : (tileWidth * baseTex.image.height) / baseTex.image.width;

                tex.repeat.set(width / tileWidth, height / tileH);
                material.map = tex;
                material.color.set(0xffffff);
                material.needsUpdate = true;
            }
        } catch (error) {
            console.error(`Unable to load stone textures for ${this.constructor.name}:`, error);
        }
    }

    onResize(width, height) {
        this.camera.aspect = width / height;
        this.camera.updateProjectionMatrix();
        this.canvasWidth = width;
        this.canvasHeight = height;
    }

    movePlayers(deltaTime, movements) {
        if (!this.physicsEngine || !this.controller || !this.player1 || !this.player2) return;

        const movement1 = movements.movement1;
        const movement2 = movements.movement2;

        // Update player positions
        const translation1 = this.controller.computedMovement(this.player1.getCollider(), movement1, deltaTime, this.speed);
        this.player1.translate(translation1);

        const translation2 = this.controller.computedMovement(this.player2.getCollider(), movement2, deltaTime, this.speed);
        this.player2.translate(translation2);
    }

    syncPlayerPosition(player) {
        player.body.setTranslation(player.mesh.position, true);
        this.physicsEngine.world.propagateModifiedBodyPositionsToColliders();
        this.physicsEngine.world.updateSceneQueries();
    }

    addPlayerBoundary(width, height, depth, x, y, z) {
        const { RAPIER, world } = this.physicsEngine;
        world.createCollider(
            RAPIER.ColliderDesc.cuboid(width / 2, height / 2, depth / 2)
                .setTranslation(x, y, z)
        );
    }

    initInteractables() {
        for (const { mesh, onInteract } of this.pendingInteractables) {
            this.addInteractable(mesh, onInteract);
        }
        this.pendingInteractables = [];
    }

    registerInteractable(mesh, onInteract) {
        if (this.physicsEngine) {
            this.addInteractable(mesh, onInteract);
        } else {
            this.pendingInteractables.push({ mesh, onInteract });
        }
    }

    addInteractable(mesh, onInteract) {
        mesh.geometry.computeBoundingBox();
        const bb = mesh.geometry.boundingBox;
        const hx = (bb.max.x - bb.min.x) / 2;
        const hy = (bb.max.y - bb.min.y) / 2;
        const hz = (bb.max.z - bb.min.z) / 2;

        const collider = this.physicsEngine.world.createCollider(
            this.physicsEngine.RAPIER.ColliderDesc
                .cuboid(hx, hy, hz)
                .setTranslation(mesh.position.x, mesh.position.y, mesh.position.z)
                .setActiveEvents(this.physicsEngine.RAPIER.ActiveEvents.COLLISION_EVENTS) // Enables event reporting
                .setActiveCollisionTypes(
                    this.physicsEngine.RAPIER.ActiveCollisionTypes.DEFAULT |
                    this.physicsEngine.RAPIER.ActiveCollisionTypes.KINEMATIC_FIXED
                ),
            // If attached to a rigid body, pass it here; otherwise leave blank for fixed world colliders
        );

        collider.userData = { name: onInteract };
    }

    registerPhysicsMesh(mesh, mass, restitution = 0) {
        if (this.physicsEngine) {
            this.physicsEngine.addMesh(mesh, mass, restitution);
        } else {
            mesh.userData.physics = { mass, restitution };
        }
    }

    addStaticBoxCollider(width, height, depth, position, rotY = 0, name = "") {
        const hitbox = new THREE.Mesh(
            new THREE.BoxGeometry(width, height, depth),
            new THREE.MeshBasicMaterial({ visible: false }),
        );
        hitbox.position.copy(position);
        hitbox.rotation.y = rotY;
        if (name) hitbox.name = name;
        this.registerPhysicsMesh(hitbox, 0, 0);
        this.scene.add(hitbox);
        return hitbox;
    }

    random(min, max) {
        return Math.random() * (max - min) + min;
    }

    setPlayer1(player) {
        this.player1 = player;
    }

    setPlayer2(player) {
        this.player2 = player;
    }

    setSpeed(newSpeed) {
        this.speed = newSpeed;
        return this.speed;
    }

    getScene() {
        return this.scene;
    }

    getCamera() {
        return this.camera;
    }

    getPlayers() {
        return { player1: this.player1, player2: this.player2 };
    }

    // ===========================================
    // ABSTRACT METHODS (Subclasses MUST override)
    // ===========================================

    /**
     * Build the room's lights, geometry, and props (no physics yet).
     */
    build() {
        throw new Error("Method 'build()' must be implemented.");
    }

    /**
     * Build the players players.
     */
    setUpPlayers() {
        throw new Error("Method 'setUpPlayers()' must be implemented.");
    }

    /**
     * Attach the PhysicsEngine, initialize colliders, controllers, and interactable
     */
    enablePhysics(physicsEngine) {
        throw new Error("Method 'enablePhysics(physicsEngine)' must be implemented.");
    }

    /**
     * Update room logic.
     */
    animate(elapsed, delta, inputs) {
        throw new Error("Method 'animate(deltaTime, inputs)' must be implemented.");
    }

}

export default BaseRoom;