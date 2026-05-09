/**
 * bus.js
 * 
 * Bus vehicle physics implementation
 * Includes: engine torque curve, drivetrain, resistive forces, braking, steering
 */

import { PhysicsWorld } from './physics.js';

export class Bus {
    constructor(position) {
        this.position = position;
        this.chassis = null;
        this.wheels = [];
        
        // Vehicle specs
        this.mass = 5000; // kg (loaded bus)
        this.wheelRadius = 0.5; // m
        this.wheelMass = 50; // kg per wheel
        this.width = 2.5; // m
        this.height = 3.0; // m
        this.length = 11.0; // m
        
        // Engine parameters
        this.rpm = 0;
        this.idleRpm = 800;
        this.maxRpm = 3000;
        this.rpmDecayRate = 200; // rpm/s when coasting
        
        // Throttle and control
        this.throttle = 0; // 0-1
        this.brakePressure = 0; // 0-1
        this.steeringInput = 0; // -1 to 1
        this.steeringAngle = 0; // current steering angle
        this.maxSteeringAngle = 45; // degrees at low speed
        
        // Drivetrain
        this.currentGear = 0; // -1=reverse, 0=neutral, 1-4=forward gears
        this.gearRatios = [3.5, 2.8, 1.8, 1.0]; // Forward gears 1-4
        this.reverseRatio = 3.2;
        this.finalDrive = 3.2;
        this.drivetrainEfficiency = 0.85;
        
        // Fuel system
        this.fuelCapacity = 200; // liters
        this.fuel = 200; // current fuel
        this.fuelConsumptionBase = 0.8; // L/h at idle
        
        // Velocity and forces
        this.velocity = { x: 0, y: 0, z: 0 };
        this.angularVelocity = { x: 0, y: 0, z: 0 };
        
        // Resistance coefficients
        this.Crr = 0.008; // Rolling resistance (tire+bearing)
        this.Cd = 0.7; // Aerodynamic drag coefficient
        this.frontalArea = 8.0; // m²
        this.airDensity = 1.225; // kg/m³
        
        // Tire grip
        this.tireGrip = 0.85; // mu (friction coefficient)
        this.corneringStiffness = 80000; // N/rad
        
        // Braking
        this.maxBrakeTorque = 3000; // Nm
        this.brakePressureMultiplier = 0.9; // 0-0.9 range for brake pressure
        
        // Physics reference
        this.physicsWorld = null;
    }

    /**
     * Initialize bus in physics world
     * 
     * @param {PhysicsWorld} physicsWorld - Physics world instance
     */
    async init(physicsWorld) {
        this.physicsWorld = physicsWorld;
        
        // Create chassis
        this.chassis = physicsWorld.createVehicleBody(
            this.position,
            this.mass,
            { width: this.width, height: this.height, length: this.length }
        );
        
        // Create wheels
        this.wheels = physicsWorld.createWheels(this.chassis, this.wheelRadius, this.wheelMass);
    }

    /**
     * ENGINE TORQUE CURVE
     * 
     * Realistic torque curve for a diesel bus engine
     * Peak torque: 1100 Nm at 1400 rpm
     * 
     * @param {number} rpm - Engine RPM
     * @returns {number} Torque in Nm
     */
    getTorqueAtRpm(rpm) {
        // Curve data points: [rpm, torque_Nm]
        const torqueCurve = [
            [800, 300],      // Idle
            [1000, 600],
            [1200, 850],
            [1400, 1100],    // Peak torque
            [1600, 1050],
            [2000, 850],
            [2400, 650],
            [3000, 500]      // Redline
        ];
        
        // Clamp RPM to valid range
        if (rpm < 800) return 300;
        if (rpm > 3000) return 500;
        
        // Linear interpolation between curve points
        for (let i = 0; i < torqueCurve.length - 1; i++) {
            const [rpm1, torque1] = torqueCurve[i];
            const [rpm2, torque2] = torqueCurve[i + 1];
            
            if (rpm >= rpm1 && rpm <= rpm2) {
                const t = (rpm - rpm1) / (rpm2 - rpm1);
                return torque1 + (torque2 - torque1) * t;
            }
        }
        
        return 500;
    }

    /**
     * DRIVETRAIN CALCULATION
     * 
     * Calculate wheel drive force from engine torque
     * Formula: wheel_torque = engine_torque * gear_ratio * final_drive * efficiency
     *          drive_force = wheel_torque / wheel_radius
     * 
     * @returns {number} Drive force in Newtons (per wheel)
     */
    calculateDriveForce() {
        if (this.currentGear === 0 || this.fuel <= 0) {
            return 0;
        }
        
        const engineTorque = this.getTorqueAtRpm(this.rpm);
        
        let gearRatio = 0;
        if (this.currentGear === -1) {
            gearRatio = this.reverseRatio;
        } else if (this.currentGear >= 1 && this.currentGear <= 4) {
            gearRatio = this.gearRatios[this.currentGear - 1];
        }
        
        // Wheel torque
        const wheelTorque = engineTorque * gearRatio * this.finalDrive * this.drivetrainEfficiency;
        
        // Drive force at wheel (4 wheels distribute power)
        const forcePerWheel = wheelTorque / this.wheelRadius / 4;
        
        return forcePerWheel * this.throttle;
    }

    /**
     * ROLLING RESISTANCE FORCE
     * 
     * F_rr = Crr * m * g
     * Always opposes direction of motion
     * 
     * @param {number} speed - Current speed in m/s
     * @returns {number} Resistance force in Newtons
     */
    getRollingResistance(speed) {
        if (Math.abs(speed) < 0.01) return 0;
        
        const normalForce = this.mass * 9.81;
        const resistance = this.Crr * normalForce;
        
        // Oppose motion direction
        return resistance * (speed > 0 ? -1 : 1);
    }

    /**
     * AERODYNAMIC DRAG FORCE
     * 
     * F_drag = 0.5 * rho * Cd * A * v²
     * Always opposes direction of motion
     * 
     * @param {number} speed - Current speed in m/s
     * @returns {number} Drag force in Newtons
     */
    getAerodynamicDrag(speed) {
        if (Math.abs(speed) < 0.01) return 0;
        
        const dragForce = 0.5 * this.airDensity * this.Cd * this.frontalArea * (speed * speed);
        
        // Oppose motion direction
        return dragForce * (speed > 0 ? -1 : 1);
    }

    /**
     * ENGINE BRAKING TORQUE
     * 
     * When throttle = 0, apply small opposing torque proportional to RPM
     * Simulates compression braking
     * 
     * @returns {number} Braking force in Newtons
     */
    getEngineBrakingForce() {
        if (this.throttle > 0.1 || this.currentGear === 0) return 0;
        
        // Engine braking torque (proportional to RPM and gear ratio)
        let gearRatio = this.currentGear === -1 ? this.reverseRatio : 
                        this.gearRatios[Math.max(0, this.currentGear - 1)];
        
        const engineBrakeTorque = (this.rpm / this.maxRpm) * 200 * gearRatio; // 200 Nm base
        const brakingForce = (engineBrakeTorque / this.wheelRadius) * this.drivetrainEfficiency / 4;
        
        return brakingForce;
    }

    /**
     * HYDRAULIC BRAKE FORCE
     * 
     * Proportional to brake pressure and current speed
     * 
     * @param {number} speed - Current speed in m/s
     * @returns {number} Braking force in Newtons
     */
    getHydraulicBrakeForce(speed) {
        if (this.brakePressure <= 0) return 0;
        
        const maxBrakingForce = this.maxBrakeTorque / this.wheelRadius;
        return maxBrakingForce * this.brakePressure * Math.sign(speed);
    }

    /**
     * FUEL CONSUMPTION
     * 
     * Fuel burn = base_rate + (engine_load * rpm_factor)
     * Units: L/h
     * 
     * @returns {number} Fuel consumption in L/s
     */
    calculateFuelConsumption() {
        if (this.fuel <= 0 || this.currentGear === 0) return 0;
        
        const engineTorque = this.getTorqueAtRpm(this.rpm);
        const peakTorque = 1100;
        const engineLoad = Math.min(1, (engineTorque / peakTorque) * (this.throttle || 0.1));
        
        // Fuel consumption curve (L/h)
        const idleConsumption = 3; // L/h at idle
        const maxConsumption = 35; // L/h at full throttle, max RPM
        
        const consumption = idleConsumption + (maxConsumption - idleConsumption) * engineLoad;
        
        // Convert L/h to L/s
        return consumption / 3600;
    }

    /**
     * RPM MANAGEMENT
     * 
     * Update RPM based on throttle and gear
     * Include rev limiter at max RPM
     * 
     * @param {number} deltaTime - Frame time in seconds
     * @param {number} wheelRpm - Estimated wheel RPM from vehicle speed
     */
    updateRpm(deltaTime, wheelRpm) {
        if (this.currentGear === 0) {
            // Neutral: coast down to idle
            const targetRpm = this.idleRpm;
            this.rpm = this.rpm * 0.95 + targetRpm * 0.05;
            return;
        }
        
        // Calculate engine RPM from wheel RPM and gear
        let gearRatio = this.currentGear === -1 ? this.reverseRatio :
                        this.gearRatios[Math.max(0, this.currentGear - 1)];
        
        const engineRpmFromWheel = wheelRpm * gearRatio * this.finalDrive;
        
        // Target RPM based on throttle
        const targetRpm = this.idleRpm + (this.maxRpm - this.idleRpm) * this.throttle;
        
        // Blend wheel RPM with target RPM
        const blendedRpm = engineRpmFromWheel * 0.7 + targetRpm * 0.3;
        
        // Rev limiter
        if (blendedRpm > this.maxRpm) {
            this.rpm = this.maxRpm;
        } else {
            this.rpm = blendedRpm;
        }
        
        // Ensure minimum idle RPM
        if (this.rpm < this.idleRpm && this.currentGear !== 0) {
            this.rpm = this.idleRpm;
        }
    }

    /**
     * GEARBOX AUTOMATION
     * 
     * Simple automatic transmission logic
     * Upshift when RPM > 2400, downshift when RPM < 1200
     * 
     * @param {number} speed - Current speed in m/s
     */
    updateGear(speed) {
        // Neutral check
        if (this.currentGear === 0) {
            if (Math.abs(speed) < 0.5 && this.throttle > 0) {
                this.currentGear = 1;
            }
            return;
        }
        
        // Upshift logic
        if (this.currentGear > 0 && this.currentGear < 4) {
            if (this.rpm > 2400) {
                this.currentGear = Math.min(4, this.currentGear + 1);
            }
        }
        
        // Downshift logic
        if (this.currentGear > 1) {
            if (this.rpm < 1000) {
                this.currentGear = Math.max(1, this.currentGear - 1);
            }
        }
        
        // Reverse management
        if (this.currentGear === -1 && speed > 0) {
            this.currentGear = 1;
        }
    }

    /**
     * STEERING AND LATERAL SLIP
     * 
     * Speed-dependent steering with tire slip approximation
     * 
     * @param {number} speed - Current speed in m/s
     * @param {number} deltaTime - Frame time in seconds
     */
    updateSteering(speed, deltaTime) {
        // Speed-dependent max steering angle
        // At low speeds: full steering, at high speeds: reduced
        const speedFactor = Math.max(0.3, 1 - (Math.abs(speed) / 25)); // Full at <5 m/s, reduced at >25 m/s
        const maxSteer = (this.maxSteeringAngle * speedFactor) * Math.PI / 180;
        
        // Smooth steering input
        const targetAngle = this.steeringInput * maxSteer;
        this.steeringAngle = this.steeringAngle * 0.85 + targetAngle * 0.15;
    }

    /**
     * LATERAL FORCE FROM TIRES
     * 
     * Simplified tire slip circle:
     * Compute lateral force from steering and speed
     * 
     * @param {number} speed - Current speed in m/s
     * @returns {number} Lateral force in Newtons
     */
    getLateralForce(speed) {
        if (Math.abs(speed) < 0.5) return 0;
        
        // Lateral acceleration from steering
        const wheelbase = 5.5; // m
        const slipAngle = Math.atan2(Math.sin(this.steeringAngle) * speed, wheelbase);
        
        // Tire grip limit
        const maxLateralForce = this.tireGrip * this.mass * 9.81;
        
        // Cornering force (simplified linear region)
        const lateralForce = this.corneringStiffness * slipAngle;
        
        // Clip to friction circle
        return Math.max(-maxLateralForce, Math.min(maxLateralForce, lateralForce));
    }

    /**
     * UPDATE BUS PHYSICS
     * 
     * Main physics update loop
     * Apply all forces and torques to chassis
     * 
     * @param {number} deltaTime - Frame time in seconds
     */
    update(deltaTime) {
        if (!this.chassis) return;
        
        // Current speed (forward direction)
        const speed = this.chassis.velocity.z;
        const wheelRpm = Math.abs(speed) * 60 / (2 * Math.PI * this.wheelRadius);
        
        // Update RPM
        this.updateRpm(deltaTime, wheelRpm);
        
        // Update automatic gearbox
        this.updateGear(speed);
        
        // Update steering
        this.updateSteering(speed, deltaTime);
        
        // ===== FORCE CALCULATIONS =====
        
        // 1. Drive force
        const driveForce = this.calculateDriveForce();
        
        // 2. Resistive forces
        const rollingResistance = this.getRollingResistance(speed);
        const aeroDrag = this.getAerodynamicDrag(speed);
        const engineBraking = this.getEngineBrakingForce();
        const hydraulicBrake = this.getHydraulicBrakeForce(speed);
        
        // 3. Lateral forces
        const lateralForce = this.getLateralForce(speed);
        
        // Total longitudinal force
        const totalLongitudinalForce = driveForce + rollingResistance + aeroDrag + engineBraking + hydraulicBrake;
        
        // Apply forces to chassis
        // Forward/backward (Z-axis)
        this.chassis.velocity.z += (totalLongitudinalForce / this.mass) * deltaTime;
        
        // Lateral (X-axis) - from steering
        if (Math.abs(speed) > 0.5) {
            this.chassis.velocity.x += (lateralForce / this.mass) * deltaTime;
        }
        
        // Apply yaw torque from steering (turning)
        const yawTorque = lateralForce * (this.length / 2) * Math.sin(this.steeringAngle);
        this.chassis.angularVelocity.y += yawTorque * deltaTime;
        
        // Update fuel
        const fuelBurn = this.calculateFuelConsumption();
        this.fuel = Math.max(0, this.fuel - fuelBurn * deltaTime);
        
        // Limit max speeds
        const maxSpeed = 35; // m/s (126 km/h)
        if (Math.abs(this.chassis.velocity.z) > maxSpeed) {
            this.chassis.velocity.z = Math.sign(this.chassis.velocity.z) * maxSpeed;
        }
    }

    /**
     * Get current speed in km/h
     * @returns {number}
     */
    getSpeedKmh() {
        const speedMs = Math.abs(this.chassis.velocity.z);
        return speedMs * 3.6;
    }

    /**
     * Get current status
     * @returns {object}
     */
    getStatus() {
        return {
            speed: this.getSpeedKmh(),
            rpm: Math.round(this.rpm),
            gear: this.currentGear === 0 ? 'N' : (this.currentGear === -1 ? 'R' : this.currentGear),
            throttle: Math.round(this.throttle * 100),
            fuel: this.fuel.toFixed(1),
            steeringAngle: this.steeringAngle
        };
    }
}
