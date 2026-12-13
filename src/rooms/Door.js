import * as THREE from "three";

export function addMazeStyleDoor(
    parent,
    { x, y = 0, z, width = 3, height = 4 },
) {
    const wood = new THREE.MeshStandardMaterial({ color: 0x654229, roughness: 0.85 });
    const frame = new THREE.MeshStandardMaterial({ color: 0x34251a, roughness: 0.9 });
    const brass = new THREE.MeshStandardMaterial({ color: 0xc58b36, metalness: 0.65, roughness: 0.35 });
    const addPiece = (geometry, material, position, target = parent) => {
        const mesh = new THREE.Mesh(geometry, material);
        mesh.position.copy(position);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        target.add(mesh);
        return mesh;
    };

    const panel = new THREE.Group();
    panel.position.set(x - width / 2, y, z);
    parent.add(panel);

    const frameWidth = width / 15;
    const frameDepth = width / 10;
    const panelDepth = height * 0.04;
    const panelGap = height * 0.03;
    addPiece(
        new THREE.BoxGeometry(width, height, panelDepth),
        frame,
        new THREE.Vector3(width / 2, height / 2, 0),
        panel,
    );
    for (let i = 0; i < 6; i++) {
        addPiece(
            new THREE.BoxGeometry(width / 6 * 0.96, height - panelGap, panelDepth * 0.75),
            wood,
            new THREE.Vector3((i + 0.5) * width / 6, height / 2, panelDepth * 0.625),
            panel,
        );
    }

    addPiece(
        new THREE.BoxGeometry(frameWidth, height, frameDepth),
        frame,
        new THREE.Vector3(x - width / 2, y + height / 2, z + frameDepth / 3),
    );
    addPiece(
        new THREE.BoxGeometry(frameWidth, height, frameDepth),
        frame,
        new THREE.Vector3(x + width / 2, y + height / 2, z + frameDepth / 3),
    );
    addPiece(
        new THREE.BoxGeometry(width + frameWidth, height / 20, frameDepth),
        frame,
        new THREE.Vector3(x, y + height - height / 40, z + frameDepth / 3),
    );

    addPiece(
        new THREE.SphereGeometry(width / 30, 16, 8),
        brass,
        new THREE.Vector3(width - width / 6, height * 0.45, width / 12),
        panel,
    );
    return panel;
}
