/**
 * physics.js
 * 
 * Physics world setup using Cannon-es
 * Handles gravity, friction, and body creation
 */

export class PhysicsWorld {
    constructor() {
        this.cannon = null;
        this.world = null;
        this.bodies = [];
        this.groundBody = null;
    }

    /**
     * Initialize physics world with Cannon.js
     */
    async init() {
        return new Promise((resolve, reject) => {
            // Load Cannon.js from CDN
            const script = document.createElement('script');
            script.src = 'https://cdn.jsdelivr.net/npm/cannon@0.19.0/build/cannon.min.js';
            
            script.onload = () => {
                try {
                    // Access CANNON from window
                    if (!window.CANNON) {
                        throw new Error('CANNON library did not load');
                    }
                    
                    const CANNON = window.CANNON;
                    this.cannon = CANNON;
                    
                    // Create physics world
                    this.world = new CANNON.World();
                    this.world.gravity.set(0, -9.81, 0);
                    this.world.defaultContactMaterial.friction = 0.3;
                    
                    // Create ground (static body)
                    const groundShape = new CANNON.Plane();
                    this.groundBody = new CANNON.Body({
                        mass: 0
                    });
                    this.groundBody.addShape(groundShape);
                    this.world.addBody(this.groundBody);
                    
                    resolve();
                } catch (err) {
                    console.error('Physics init error:', err);
                    reject(err);
                }
            };
            
            script.onerror = () => {
                console.error('Failed to load script');
                reject(new Error('Failed to load Cannon.js'));
            };
            
            document.head.appendChild(script);
        });
    }

    /**
     * Create a vehicle body
     * 
     * @param {THREE.Vector3} position - Initial position
     * @param {number} mass - Vehicle mass (kg)
     * @param {object} dimensions - {width, height, length}
     */
    createVehicleBody(position, mass, dimensions) {
        const CANNON = this.cannon;
        
        // Bus as a compound body: chassis + wheels
        const chassisShape = new CANNON.Box(
            new CANNON.Vec3(dimensions.width / 2, dimensions.height / 2, dimensions.length / 2)
        );
        
        const chassisBody = new CANNON.Body({
            mass: mass,
            linearDamping: 0.01,
            angularDamping: 0.01
        });
        
        chassisBody.addShape(chassisShape);
        
        // Position center of mass slightly above ground (bus-like)
        // For a bus: CoM is about 1.5m above ground
        chassisBody.position.set(position.x, position.y + 1.5, position.z);
        
        this.world.addBody(chassisBody);
        this.bodies.push(chassisBody);
        
        return chassisBody;
    }

    /**
     * Create wheel spheres and attach to chassis
     * 
     * @param {CANNON.Body} chassisBody - Chassis body
     * @param {number} wheelRadius - Wheel radius (m)
     * @param {number} wheelMass - Wheel mass (kg)
     */
    createWheels(chassisBody, wheelRadius, wheelMass) {
        const CANNON = this.cannon;
        
        const wheelShape = new CANNON.Sphere(wheelRadius);
        const wheels = [];
        
        // Bus wheelbase and track
        const wheelBase = 5.5; // m (front to rear)
        const track = 2.4; // m (left to right)
        
        // Wheel positions relative to chassis
        const wheelPositions = [
            [-track / 2, -0.8, wheelBase / 2],    // Front left
            [track / 2, -0.8, wheelBase / 2],     // Front right
            [-track / 2, -0.8, -wheelBase / 2.5], // Rear left
            [track / 2, -0.8, -wheelBase / 2.5]   // Rear right
        ];
        
        for (let pos of wheelPositions) {
            const wheelBody = new CANNON.Body({
                mass: wheelMass,
                linearDamping: 0.01,
                angularDamping: 0.01
            });
            
            wheelBody.addShape(wheelShape);
            
            // Attach to chassis with constraint
            const constraint = new CANNON.PointToPointConstraint(
                chassisBody,
                new CANNON.Vec3(pos[0], pos[1], pos[2]),
                wheelBody,
                new CANNON.Vec3(0, 0, 0)
            );
            this.world.addConstraint(constraint);
            
            this.world.addBody(wheelBody);
            wheels.push(wheelBody);
        }
        
        return wheels;
    }

    /**
     * Step the physics simulation
     * 
     * @param {number} deltaTime - Time step (seconds)
     */
    step(deltaTime) {
        this.world.step(1 / 60, deltaTime, 3);
    }

    /**
     * Apply force to a body
     * 
     * @param {CANNON.Body} body - Target body
     * @param {THREE.Vector3} force - Force vector
     * @param {THREE.Vector3} relativePoint - Point of application relative to CoM
     */
    applyForce(body, force, relativePoint = null) {
        const f = new this.cannon.Vec3(force.x, force.y, force.z);
        
        if (relativePoint) {
            const p = new this.cannon.Vec3(relativePoint.x, relativePoint.y, relativePoint.z);
            body.applyForce(f, p);
        } else {
            body.velocity.x += f.x / body.mass;
            body.velocity.y += f.y / body.mass;
            body.velocity.z += f.z / body.mass;
        }
    }

    /**
     * Apply torque to body for rotation
     * 
     * @param {CANNON.Body} body - Target body
     * @param {THREE.Vector3} torque - Torque vector
     */
    applyTorque(body, torque) {
        const t = new this.cannon.Vec3(torque.x, torque.y, torque.z);
        body.angularVelocity.x += t.x / body.inertia.x;
        body.angularVelocity.y += t.y / body.inertia.y;
        body.angularVelocity.z += t.z / body.inertia.z;
    }
}
