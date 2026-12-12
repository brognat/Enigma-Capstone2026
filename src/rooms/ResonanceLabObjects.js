import * as THREE from "three";

// Shared by the standalone preview and the game room; these are static props only.
export function addResonanceLabObjects(scene) {
    const apparatus = new THREE.Group();
    apparatus.name = "resonance-lab-apparatus";
    scene.add(apparatus);

    const metal = new THREE.MeshStandardMaterial({
        color: 0x252a30, metalness: 0.55, roughness: 0.4,
    });
    const silver = new THREE.MeshStandardMaterial({
        color: 0x68717a, metalness: 0.6, roughness: 0.45,
    });
    const cyan = new THREE.MeshStandardMaterial({ color: 0x55e6ff });
    const amber = new THREE.MeshStandardMaterial({ color: 0xffc66d });

    function mesh(parent, geometry, material, x, y, z) {
        const object = new THREE.Mesh(geometry, material);
        object.position.set(x, y, z);
        parent.add(object);
        return object;
    }

    function box(parent, width, height, depth, material, x, y, z) {
        return mesh(parent, new THREE.BoxGeometry(width, height, depth), material, x, y, z);
    }

    function cable(points, material) {
        const path = new THREE.CatmullRomCurve3(
            points.map(([x, y, z]) => new THREE.Vector3(x, y, z)),
        );
        mesh(apparatus, new THREE.TubeGeometry(path, 40, 0.035, 8, false),
            material, 0, 0, 0);
    }

    function addStaticCollider(width, height, depth, x, y, z, name) {
        const hitbox = new THREE.Mesh(
            new THREE.BoxGeometry(width, height, depth),
            new THREE.MeshBasicMaterial({ visible: false }),
        );
        hitbox.name = name;
        hitbox.position.set(x, y, z);
        hitbox.userData.physics = { mass: 0, restitution: 0 };
        apparatus.add(hitbox);
        return hitbox;
    }

    const waterTube = new THREE.Group();
    waterTube.name = "amplitude-water-tube";
    waterTube.position.set(-5, 0, 0.5);
    apparatus.add(waterTube);
    box(waterTube, 2, 0.22, 1.6, metal, 0, 0.11, 0);
    mesh(waterTube, new THREE.CylinderGeometry(0.5, 0.5, 2.8, 40, 1, true),
        new THREE.MeshPhysicalMaterial({
            color: 0xc3eeff, transparent: true, opacity: 0.22,
            roughness: 0.08, side: THREE.DoubleSide, depthWrite: false,
        }), 0, 1.65, 0);
    mesh(waterTube, new THREE.CylinderGeometry(0.45, 0.45, 1.4, 40),
        new THREE.MeshStandardMaterial({
            color: 0x36bce7, transparent: true, opacity: 0.8, roughness: 0.22,
        }), 0, 0.95, 0);
    for (const y of [0.3, 3.05]) {
        mesh(waterTube, new THREE.CylinderGeometry(0.57, 0.57, 0.16, 40),
            metal, 0, y, 0);
    }
    box(waterTube, 0.08, 2.6, 0.08, silver, 0.7, 1.65, 0);
    for (let tick = 0; tick <= 8; tick++) {
        box(waterTube, tick % 2 === 0 ? 0.28 : 0.16, 0.035, 0.06,
            amber, 0.7, 0.4 + tick * 0.3, 0.08);
    }
    for (const [x, text, material] of [[-1.3, "FILL", cyan], [1.3, "DRAIN", amber]]) {
        box(waterTube, 0.8, 0.12, 0.12, silver, x / 1.4, 0.65, 0);
        box(waterTube, 0.12, 0.65, 0.12, silver, x, 0.95, 0);
        const wheel = mesh(waterTube, new THREE.TorusGeometry(0.28, 0.055, 10, 32),
            material, x, 1.2, 0.15);
        wheel.name = `${text.toLowerCase()}-valve`;
        box(waterTube, 0.48, 0.055, 0.07, material, x, 1.2, 0.15);
        box(waterTube, 0.055, 0.48, 0.07, material, x, 1.2, 0.15);
    }
    cable([[-4.4, 0.25, 0.5], [-3.6, 0.08, 1], [-2, 0.06, 0.8], [-0.8, 0.15, 0.3]], amber);
    addStaticCollider(3.3, 3.1, 1.6, -5, 1.55, 0.5, "amplitude-water-tube-collider");

    const string = new THREE.Group();
    string.name = "frequency-tuning-string";
    string.position.set(0, 0, 2.6);
    apparatus.add(string);
    box(string, 3.6, 0.18, 0.85, metal, 0, 0.7, 0);
    for (const x of [-1.4, 1.4]) {
        box(string, 0.16, 0.65, 0.5, silver, x, 0.33, 0);
        box(string, 0.14, 0.45, 0.3, silver, x, 1, 0);
    }
    const tautString = mesh(string, new THREE.CylinderGeometry(0.025, 0.025, 2.8, 8),
        cyan, 0, 1.15, 0);
    tautString.rotation.z = Math.PI / 2;
    const tuningPeg = mesh(string, new THREE.CylinderGeometry(0.1, 0.1, 0.6, 16),
        silver, 1.4, 1.15, 0);
    tuningPeg.rotation.x = Math.PI / 2;
    box(string, 0.48, 0.13, 0.12, cyan, 1.4, 1.15, 0.35);
    cable([[-1.4, 0.7, 2.6], [-2, 0.08, 2], [-1.3, 0.06, 1], [-0.7, 0.15, 0.5]], cyan);
    addStaticCollider(3.6, 1.3, 0.9, 0, 0.65, 2.6, "frequency-tuning-string-collider");

    const playShape = new THREE.Shape();
    playShape.moveTo(-0.22, -0.32);
    playShape.lineTo(0.34, 0);
    playShape.lineTo(-0.22, 0.32);
    playShape.closePath();
    const playGeometry = new THREE.ShapeGeometry(playShape);

    for (const [x, player, material] of [
        [-1.5, 1, cyan], [1.5, 2, amber],
    ]) {
        const pad = new THREE.Group();
        pad.name = `player-${player}-play-pad`;
        pad.position.set(x, 0, 4.7);
        apparatus.add(pad);
        mesh(pad, new THREE.CylinderGeometry(0.85, 0.9, 0.14, 40), metal, 0, 0.07, 0);
        mesh(pad, new THREE.CylinderGeometry(0.72, 0.72, 0.06, 40), material, 0, 0.17, 0);
        const playIcon = mesh(pad, playGeometry, metal, 0, 0.205, 0);
        playIcon.rotation.x = -Math.PI / 2;
        playIcon.name = `player-${player}-play-icon`;
    }

    const barrierFrame = new THREE.Group();
    barrierFrame.name = "glass-barrier-frame";
    barrierFrame.position.z = -8;
    apparatus.add(barrierFrame);
    for (const x of [-1.94, 1.94]) {
        box(barrierFrame, 0.12, 4, 0.2, silver, x, 2, 0);
    }
    for (const y of [0.06, 3.94]) {
        box(barrierFrame, 4, 0.12, 0.2, silver, 0, y, 0);
    }
    const glintMaterial = new THREE.MeshBasicMaterial({
        color: 0xc3eeff, transparent: true, opacity: 0.35, depthWrite: false,
    });
    for (const x of [-0.85, 0.8]) {
        const glint = box(barrierFrame, 0.04, 1.35, 0.01, glintMaterial, x, 2.1, 0.015);
        glint.rotation.z = -0.35;
    }

    const exit = new THREE.Group();
    exit.name = "exit-door";
    exit.position.set(0, 0, -11);
    apparatus.add(exit);
    box(exit, 3, 3.65, 0.18, metal, 0, 1.825, 0);
    box(exit, 2.6, 3.25, 0.05, silver, 0, 1.75, 0.12);
    box(exit, 0.55, 0.1, 0.12, amber, 0.75, 1.7, 0.22);
}
