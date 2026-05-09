/**
 * main.js
 * 
 * Bus Fleet Simulator
 * Nairobi → Thika route with Three.js + Cannon-es physics
 */

import { Bus } from './bus.js';
import { PhysicsWorld } from './physics.js';

// ===== THREE.JS SETUP =====
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 5000);
const renderer = new THREE.WebGLRenderer({ canvas: document.getElementById('canvas'), antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setClearColor(0x87ceeb); // Sky blue
renderer.shadowMap.enabled = true;

// ===== PHYSICS WORLD =====
const physicsWorld = new PhysicsWorld();

// ===== GAME STATE =====
const gameState = {
    bus: null,
    physicsInitialized: false,
    clock: new THREE.Clock(),
    distance: 0,
    passengers: 0,
    money: 0,
    currentStop: 0,
    completedStops: [],
    startTime: Date.now(),
};

// ===== ROUTE DEFINITION =====
const route = [
    { name: 'Nairobi CBD', position: { x: 0, y: 0, z: 0 }, passengers: 50 },
    { name: 'Ruiru', position: { x: 50, y: 0, z: 100 }, passengers: 25 },
    { name: 'Juja', position: { x: 100, y: 0, z: 200 }, passengers: 15 },
    { name: 'Thika', position: { x: 150, y: 0, z: 300 }, passengers: 10 }
];

// ===== INPUT HANDLING =====
const input = {
    forward: false,
    backward: false,
    left: false,
    right: false,
    brake: false,
    reverse: false
};

window.addEventListener('keydown', (e) => {
    switch(e.key.toLowerCase()) {
        case 'w': input.forward = true; break;
        case 'a': input.left = true; break;
        case 's': input.backward = true; break;
        case 'd': input.right = true; break;
        case 'arrowup': input.forward = true; e.preventDefault(); break;
        case 'arrowdown': input.backward = true; e.preventDefault(); break;
        case ' ': input.brake = true; e.preventDefault(); break;
        case 'r': input.reverse = true; break;
    }
});

window.addEventListener('keyup', (e) => {
    switch(e.key.toLowerCase()) {
        case 'w': input.forward = false; break;
        case 'a': input.left = false; break;
        case 's': input.backward = false; break;
        case 'd': input.right = false; break;
        case 'arrowup': input.forward = false; break;
        case 'arrowdown': input.backward = false; break;
        case ' ': input.brake = false; break;
        case 'r': input.reverse = false; break;
    }
});

// ===== ENVIRONMENT SETUP =====
function setupEnvironment() {
    // Lighting
    const sunLight = new THREE.DirectionalLight(0xffffff, 0.8);
    sunLight.position.set(100, 100, 100);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.width = 2048;
    sunLight.shadow.mapSize.height = 2048;
    scene.add(sunLight);

    const ambientLight = new THREE.AmbientLight(0xffffff, 0.4);
    scene.add(ambientLight);

    // Road
    const roadGeometry = new THREE.PlaneGeometry(200, 400);
    const roadMaterial = new THREE.MeshLambertMaterial({ color: 0x333333 });
    const road = new THREE.Mesh(roadGeometry, roadMaterial);
    road.rotation.x = -Math.PI / 2;
    road.receiveShadow = true;
    scene.add(road);

    // Road markings (center line)
    const lineGeometry = new THREE.BufferGeometry();
    const points = [];
    for (let z = -200; z <= 200; z += 10) {
        points.push(new THREE.Vector3(0, 0.01, z));
    }
    lineGeometry.setFromPoints(points);
    const lineMaterial = new THREE.LineBasicMaterial({ color: 0xffff00, linewidth: 2 });
    const centerLine = new THREE.Line(lineGeometry, lineMaterial);
    scene.add(centerLine);

    // Ground beyond road
    const groundGeometry = new THREE.PlaneGeometry(500, 500);
    const groundMaterial = new THREE.MeshLambertMaterial({ color: 0x2d8a2d });
    const ground = new THREE.Mesh(groundGeometry, groundMaterial);
    ground.rotation.x = -Math.PI / 2;
    ground.position.z = -20;
    ground.receiveShadow = true;
    scene.add(ground);

    // Stop markers
    route.forEach((stop, idx) => {
        const marker = new THREE.Mesh(
            new THREE.CylinderGeometry(5, 5, 0.1, 32),
            new THREE.MeshStandardMaterial({ color: 0x00ff00, emissive: 0x00aa00 })
        );
        marker.position.set(stop.position.x, 0.1, stop.position.z);
        marker.userData = { stopIndex: idx, isStop: true };
        scene.add(marker);

        // Stop label (using a simple text sprite)
        const canvas = document.createElement('canvas');
        canvas.width = 256;
        canvas.height = 64;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#00ff00';
        ctx.font = 'bold 32px Arial';
        ctx.textAlign = 'center';
        ctx.fillText(stop.name, 128, 40);
        
        const texture = new THREE.CanvasTexture(canvas);
        const spriteMaterial = new THREE.SpriteMaterial({ map: texture });
        const sprite = new THREE.Sprite(spriteMaterial);
        sprite.position.set(stop.position.x, 15, stop.position.z);
        sprite.scale.set(20, 5, 1);
        scene.add(sprite);
    });
}

// ===== BUS VISUAL =====
function createBusGeometry() {
    const group = new THREE.Group();

    // Chassis
    const chassisGeometry = new THREE.BoxGeometry(2.5, 3.0, 11.0);
    const chassisMaterial = new THREE.MeshStandardMaterial({ color: 0xff6600, metalness: 0.3 });
    const chassis = new THREE.Mesh(chassisGeometry, chassisMaterial);
    chassis.castShadow = true;
    chassis.receiveShadow = true;
    chassis.position.y = 1.5;
    group.add(chassis);

    // Cabin
    const cabinGeometry = new THREE.BoxGeometry(2.3, 2.2, 2.5);
    const cabinMaterial = new THREE.MeshStandardMaterial({ color: 0xff8800 });
    const cabin = new THREE.Mesh(cabinGeometry, cabinMaterial);
    cabin.castShadow = true;
    cabin.position.set(0, 3.5, 3.0);
    group.add(cabin);

    // Windows
    const windowMaterial = new THREE.MeshStandardMaterial({ color: 0x4488ff, metalness: 0.8 });
    const windowGeometry = new THREE.BoxGeometry(0.5, 1.5, 2.0);
    
    for (let i = 0; i < 4; i++) {
        const window = new THREE.Mesh(windowGeometry, windowMaterial);
        window.position.set(1.2, 3.2, 2 - i * 1.5);
        window.castShadow = true;
        group.add(window);

        const windowL = new THREE.Mesh(windowGeometry, windowMaterial);
        windowL.position.set(-1.2, 3.2, 2 - i * 1.5);
        windowL.castShadow = true;
        group.add(windowL);
    }

    // Wheels
    const wheelGeometry = new THREE.CylinderGeometry(0.5, 0.5, 0.4, 32);
    const wheelMaterial = new THREE.MeshStandardMaterial({ color: 0x333333, metalness: 0.8 });
    
    const wheelPositions = [
        [-1.3, 0.5, 2.5], [1.3, 0.5, 2.5],  // Front wheels
        [-1.3, 0.5, -2.5], [1.3, 0.5, -2.5] // Rear wheels
    ];

    wheelPositions.forEach(pos => {
        const wheel = new THREE.Mesh(wheelGeometry, wheelMaterial);
        wheel.rotation.z = Math.PI / 2;
        wheel.position.set(pos[0], pos[1], pos[2]);
        wheel.castShadow = true;
        group.add(wheel);
    });

    return group;
}

// ===== THIRD-PERSON CAMERA =====
function updateCamera() {
    if (!gameState.bus || !gameState.bus.chassis) return;

    const busPos = gameState.bus.chassis.position;
    const cameraDistance = 20;
    const cameraHeight = 8;

    // Camera follows behind and above bus
    const busDirection = new THREE.Vector3(
        Math.sin(gameState.bus.steeringAngle),
        0,
        Math.cos(gameState.bus.steeringAngle)
    );

    const cameraOffset = new THREE.Vector3(
        busDirection.x * cameraDistance,
        cameraHeight,
        busDirection.z * cameraDistance
    );

    camera.position.lerp(
        new THREE.Vector3(busPos.x + cameraOffset.x, busPos.y + cameraOffset.y, busPos.z + cameraOffset.z),
        0.1
    );

    camera.lookAt(busPos.x, busPos.y + 2, busPos.z);
}

// ===== UI UPDATE =====
function updateUI() {
    if (!gameState.bus) return;

    const status = gameState.bus.getStatus();
    
    document.getElementById('speed').textContent = status.speed.toFixed(1) + ' km/h';
    document.getElementById('rpm').textContent = status.rpm;
    document.getElementById('gear').textContent = status.gear;
    document.getElementById('throttle').textContent = status.throttle + '%';
    document.getElementById('fuel').textContent = status.fuel + 'L';
    document.getElementById('passengers').textContent = gameState.passengers + '/50';
    document.getElementById('money').textContent = 'KES ' + gameState.money;
    
    const elapsed = Math.floor((Date.now() - gameState.startTime) / 1000);
    const hours = Math.floor(elapsed / 3600);
    const minutes = Math.floor((elapsed % 3600) / 60);
    document.getElementById('time').textContent = String(hours).padStart(2, '0') + ':' + String(minutes).padStart(2, '0');
    document.getElementById('distance').textContent = (gameState.distance / 1000).toFixed(1) + ' km';

    // Update route info
    let stopsHTML = '';
    route.forEach((stop, idx) => {
        let className = 'stop-item';
        if (idx < gameState.currentStop) className += ' completed';
        else if (idx === gameState.currentStop) className += ' current';
        else className += ' next';
        
        stopsHTML += `<div class="${className}">${stop.name}</div>`;
    });
    document.getElementById('stopsList').innerHTML = stopsHTML;

    // Fuel warning
    const fuelBar = document.querySelector('[id="fuel"]');
    if (gameState.bus.fuel < 20) {
        fuelBar.className = 'value critical';
    } else if (gameState.bus.fuel < 50) {
        fuelBar.className = 'value warning';
    } else {
        fuelBar.className = 'value';
    }
}

// ===== GAME MESSAGES =====
function addMessage(text, type = 'info') {
    const messagesDiv = document.getElementById('messages');
    const messageEl = document.createElement('div');
    messageEl.className = 'message ' + type;
    messageEl.textContent = text;
    messagesDiv.appendChild(messageEl);
    
    if (messagesDiv.children.length > 5) {
        messagesDiv.removeChild(messagesDiv.firstChild);
    }

    setTimeout(() => messageEl.remove(), 5000);
}

// ===== CHECK STOP ARRIVAL =====
function checkStopArrival() {
    if (gameState.currentStop >= route.length) return;

    const currentStop = route[gameState.currentStop];
    const busPos = gameState.bus.chassis.position;
    const stopPos = currentStop.position;
    
    const distance = Math.sqrt(
        Math.pow(busPos.x - stopPos.x, 2) + 
        Math.pow(busPos.z - stopPos.z, 2)
    );

    if (distance < 10) {
        // Check if bus is nearly stopped
        const speed = gameState.bus.getSpeedKmh();
        if (speed < 2) {
            addMessage(`✓ Arrived at ${currentStop.name}!`, 'success');
            addMessage(`+${currentStop.passengers} passengers, +KES ${currentStop.passengers * 50}`, 'success');
            
            gameState.passengers += currentStop.passengers;
            gameState.money += currentStop.passengers * 50;
            gameState.completedStops.push(gameState.currentStop);
            gameState.currentStop++;

            if (gameState.currentStop >= route.length) {
                addMessage('🏁 JOURNEY COMPLETE! You reached Thika!', 'success');
            }
        }
    }
}

// ===== UPDATE DISTANCE =====
function updateDistance(deltaTime) {
    const speed = gameState.bus.getSpeedKmh();
    gameState.distance += (speed / 3600) * deltaTime * 1000; // Convert to meters
}

// ===== PHYSICS UPDATE WITH BUS CONTROL =====
function updateBusControl() {
    // Throttle
    if (input.forward) {
        gameState.bus.throttle = Math.min(1, gameState.bus.throttle + 0.1);
    } else if (input.backward) {
        gameState.bus.throttle = Math.max(-0.5, gameState.bus.throttle - 0.1);
    } else {
        gameState.bus.throttle *= 0.95; // Decay
    }

    // Brake
    if (input.brake) {
        gameState.bus.brakePressure = Math.min(1, gameState.bus.brakePressure + 0.15);
    } else {
        gameState.bus.brakePressure *= 0.90;
    }

    // Steering
    if (input.left) {
        gameState.bus.steeringInput = Math.max(-1, gameState.bus.steeringInput - 0.1);
    } else if (input.right) {
        gameState.bus.steeringInput = Math.min(1, gameState.bus.steeringInput + 0.1);
    } else {
        gameState.bus.steeringInput *= 0.85; // Return to center
    }

    // Gear
    if (input.reverse && gameState.bus.currentGear !== -1) {
        gameState.bus.currentGear = -1;
    }
}

// ===== MAIN ANIMATION LOOP =====
async function animate() {
    requestAnimationFrame(animate);

    const deltaTime = Math.min(0.016, gameState.clock.getDelta()); // Cap at 60 FPS

    if (!gameState.physicsInitialized) {
        return;
    }

    // Update bus control
    updateBusControl();

    // Update bus physics
    gameState.bus.update(deltaTime);

    // Physics simulation
    physicsWorld.step(deltaTime);

    // Update bus visual mesh to match physics body
    if (gameState.busMesh) {
        gameState.busMesh.position.copy(gameState.bus.chassis.position);
        gameState.busMesh.quaternion.copy(gameState.bus.chassis.quaternion);
    }

    // Update camera
    updateCamera();

    // Check stop arrival
    checkStopArrival();

    // Update distance
    updateDistance(deltaTime);

    // Update UI
    updateUI();

    // Render
    renderer.render(scene, camera);
}

// ===== INITIALIZATION =====
async function init() {
    try {
        // Setup environment
        setupEnvironment();

        // Initialize physics world
        await physicsWorld.init();
        addMessage('Physics initialized', 'info');

        // Create bus
        const startPos = new THREE.Vector3(route[0].position.x, 2, route[0].position.z);
        gameState.bus = new Bus(startPos);
        await gameState.bus.init(physicsWorld);

        // Create bus visual
        gameState.busMesh = createBusGeometry();
        gameState.busMesh.position.copy(startPos);
        scene.add(gameState.busMesh);

        // Initial state
        gameState.bus.currentGear = 1;
        gameState.passengers = 50; // Start with passengers from CBD
        gameState.money = 0;
        
        addMessage('🚌 Bus ready! Navigate to Thika via Ruiru and Juja', 'success');
        addMessage('Use W/↑ to accelerate, SPACE to brake, A/D to steer', 'info');

        gameState.physicsInitialized = true;

        // Set initial camera position
        camera.position.set(startPos.x + 20, startPos.y + 8, startPos.z + 20);
        camera.lookAt(startPos);

        // Start animation loop
        animate();

    } catch (error) {
        console.error('Initialization error:', error);
        addMessage('Initialization error: ' + error.message, 'error');
    }
}

// Handle window resize
window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
});

// Start the game
init();
