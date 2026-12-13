// Adapted from https://github.com/mrdoob/three.js/blob/master/examples/physics_rapier_character_controller.html

import * as THREE from "three";

export function createVictor(shirtColor = 0x4c8970) {
    const victor = new THREE.Group();
    const skin = new THREE.MeshStandardMaterial({ color: 0xc99168, roughness: 0.8 });
    const shirt = new THREE.MeshStandardMaterial({ color: shirtColor, roughness: 0.85 });
    const pants = new THREE.MeshStandardMaterial({ color: 0x394b60, roughness: 0.85 });
    const shoes = new THREE.MeshStandardMaterial({ color: 0x302a25, roughness: 0.9 });
    const addBox = (width, height, depth, y, material, x = 0) => {
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), material);
        mesh.position.set(x, y, 0);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        victor.add(mesh);
    };

    addBox(0.55, 0.72, 0.32, 1.08, shirt);
    addBox(0.2, 0.64, 0.22, 0.36, pants, -0.15);
    addBox(0.2, 0.64, 0.22, 0.36, pants, 0.15);
    addBox(0.24, 0.12, 0.32, 0.08, shoes, -0.15);
    addBox(0.24, 0.12, 0.32, 0.08, shoes, 0.15);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.25, 20, 16), skin.clone());
    head.name = "victor-head";
    head.position.set(0, 1.62, 0);
    head.castShadow = true;
    victor.add(head);

    for (const x of [-0.38, 0.38]) {
        const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.09, 0.48, 4, 8), shirt);
        arm.position.set(x, 1.08, 0);
        arm.rotation.z = x < 0 ? -0.15 : 0.15;
        arm.castShadow = true;
        victor.add(arm);

        const hand = new THREE.Mesh(new THREE.SphereGeometry(0.1, 12, 10), skin);
        hand.position.set(x * 1.1, 0.78, 0);
        victor.add(hand);
    }

    return victor;
}

class Player {

    static withModel(mesh, name, shirtColor) {
        mesh.geometry.computeBoundingBox();
        mesh.material.visible = false;
        const model = createVictor(shirtColor);
        model.position.y = mesh.geometry.boundingBox.min.y;
        mesh.add(model);
        return new Player(mesh, name);
    }

    static create(name, shirtColor, x, z) {
        const height = 1.87;
        const mesh = new THREE.Mesh(
            new THREE.BoxGeometry(0.96, height, 0.64),
            new THREE.MeshBasicMaterial({ visible: false })
        );
        mesh.name = name;
        mesh.position.set(x, height / 2, z);
        const model = createVictor(shirtColor);
        model.position.y = -height / 2;
        mesh.add(model);
        return new Player(mesh, name);
    }

    constructor(mesh, name, physics = null) {
        this.mesh = mesh;
        this.name = name;
        this.physics = null;
        this.body = null;
        this.collider = null;
        this.zone = null;
        // List to track what objects are in range of the user
        this.inRange = [];

        if (physics) {
            this.enablePhysics(physics);
        }
    }

    enablePhysics(physics) {
        this.physics = physics;
        const RAPIER = this.physics.RAPIER;

        // Create kinematic body
        const { x, y, z } = this.mesh.position;
        this.body = this.physics.world.createRigidBody(
            RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(x, y, z)
        );

        // Get parameters for Rapier cuboid collider
        this.mesh.geometry.computeBoundingBox();
        const bb = this.mesh.geometry.boundingBox;
        const halfWidth = (bb.max.x - bb.min.x) / 2;
        const halfHeight = (bb.max.y - bb.min.y) / 2;
        const halfDepth = (bb.max.z - bb.min.z) / 2;

        // Solid collider for the player's body 
        this.collider = this.physics.world.createCollider(
            RAPIER.ColliderDesc.cuboid(halfWidth, halfHeight, halfDepth),
            this.body
        );

        // Interaction zone collider
        const pad = 0.25; // Temporary until full implementation
        this.zone = this.physics.world.createCollider(
            RAPIER.ColliderDesc
                .cuboid(halfWidth + pad, halfHeight + pad, halfDepth + pad)
                .setSensor(true)
                .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS)
                .setActiveCollisionTypes(
                    RAPIER.ActiveCollisionTypes.DEFAULT | RAPIER.ActiveCollisionTypes.KINEMATIC_FIXED
                ),
            this.body
        );

        // Add helpful and neccesary stuff into userdata
        this.mesh.userData.collider = this.collider;
        this.mesh.userData.zone = this.zone;
        this.zone.userData = { name: this.name };
    }

    /**
     * Moves the player based on the translation combuted by the character controller
     * @param {Vector3} translation - The translation that should be applied to the player
     */
    translate(translation) {
        this.mesh.position.x += translation.x;
        this.mesh.position.y += translation.y;
        this.mesh.position.z += translation.z;

        // Moving the body moves both the solid collider and the zone
        if (this.body) {
            this.body.setNextKinematicTranslation(this.mesh.position);
        }
    }

    addToRange(objectName) {
        this.inRange.push(objectName);
    }

    removeFromRange(objectName) {
        const index = this.inRange.indexOf(objectName);
        if (index == -1) {
            console.log(objectName + " not in range!")
            return false;
        }
        this.inRange.splice(index, 1);
        return true;
    }

    getCollider() {
        return this.collider;
    }

    getZone() {
        return this.zone;
    }

    getInRange() {
        return this.inRange;
    }

}

export default Player;