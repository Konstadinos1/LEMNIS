// Protocol 28 - Compute & Deployment Registry Canister
// Manages ICP compute instances and Akash container deployments with strict lifecycle guards.

import Array "mo:base/Array";
import Cycles "mo:base/ExperimentalCycles";
import Nat "mo:base/Nat";
import Map "mo:base/OrderedMap";
import Principal "mo:base/Principal";
import Result "mo:base/Result";
import Text "mo:base/Text";
import Time "mo:base/Time";

persistent actor Compute {

    // Public Types
    public type InstanceStatus = {
        #running;
        #stopped;
        #terminated;
    };

    public type ComputeInstance = {
        id: Text;
        owner: Principal;
        status: InstanceStatus;
        createdAt: Time.Time;
        updatedAt: Time.Time;
        cyclesBalance: Nat;
        memory: Nat; // bytes
    };

    public type ComputeTarget = {
        #icp;
        #akash;
    };

    public type DeploymentState = {
        #pending;
        #creating;
        #active;
        #updating;
        #closing;
        #closed;
        #failed;
    };

    public type DeploymentRequest = {
        project: Text;
        target: ComputeTarget;
        image: Text;
        cpuMilli: Nat;
        memoryMiB: Nat;
        storageMiB: Nat;
        gpuCount: Nat;
        region: ?Text;
        cloudHourlyMicroUsd: Nat;
        maxHourlyMicroUsd: Nat;
        // The customer explicitly allows a price above half the cloud price.
        acceptSmallerSaving: Bool;
    };

    public type Deployment = {
        id: Text;
        project: Text;
        owner: Principal;
        target: ComputeTarget;
        image: Text;
        cpuMilli: Nat;
        memoryMiB: Nat;
        storageMiB: Nat;
        gpuCount: Nat;
        region: ?Text;
        cloudHourlyMicroUsd: Nat;
        maxHourlyMicroUsd: Nat;
        acceptSmallerSaving: Bool;
        actualHourlyMicroUsd: ?Nat;
        providerUri: ?Text;
        dseq: ?Text;
        state: DeploymentState;
        lastError: ?Text;
        createdAt: Time.Time;
        updatedAt: Time.Time;
    };

    public type CreateResult = Result.Result<ComputeInstance, Text>;
    public type DeploymentResult = Result.Result<Deployment, Text>;

    // Named limits & error strings (transient so edits apply across upgrades).
    transient let MIN_MEMORY_BYTES : Nat = 67_108_864;       // 64 MiB
    transient let MAX_MEMORY_BYTES : Nat = 68_719_476_736;   // 64 GiB
    transient let MAX_INSTANCES_PER_OWNER : Nat = 50;
    transient let MAX_DEPLOYMENTS_PER_OWNER : Nat = 50;
    transient let MIN_CPU_MILLI : Nat = 100;                 // 0.1 vCPU
    transient let MAX_CPU_MILLI : Nat = 64_000;              // 64 vCPU
    transient let MIN_MEMORY_MIB : Nat = 128;                // 128 MiB
    transient let MAX_MEMORY_MIB : Nat = 524_288;            // 512 GiB
    transient let MAX_STORAGE_MIB : Nat = 2_097_152;         // 2 TiB
    transient let MAX_GPU_COUNT : Nat = 8;
    transient let MAX_TEXT_LEN : Nat = 256;
    transient let MAX_REGION_LEN : Nat = 32;
    // The savings promise: a price limit may be at most 1/2 of what the customer's
    // cloud (AWS, Azure or Google Cloud) charges.
    transient let PROMISED_CLOUD_DIVISOR : Nat = 2;
    // Finished records kept per owner. Opening and closing costs a caller nothing,
    // so without a limit anyone could fill the canister's memory.
    transient let MAX_FINISHED_PER_OWNER : Nat = 100;

    transient let ERR_ANONYMOUS : Text = "Anonymous principal is not permitted";
    transient let ERR_NOT_AUTHORIZED : Text = "Not authorized";
    transient let ERR_NOT_CONTROLLER : Text = "Unauthorized: controller privileges required";
    transient let ERR_INSTANCE_NOT_FOUND : Text = "Instance not found";
    transient let ERR_DEPLOYMENT_NOT_FOUND : Text = "Deployment not found";
    transient let ERR_INVALID_MEMORY : Text = "Memory must be between 64 MiB and 64 GiB";
    transient let ERR_QUOTA_EXCEEDED : Text = "Active resource quota exceeded";
    transient let ERR_NO_CLOUD_PRICE : Text = "An Akash deployment needs the cloud price it is compared against";
    transient let ERR_CAP_ABOVE_PROMISE : Text = "Price limit is above half the cloud price; set acceptSmallerSaving to allow it";
    transient let ERR_NO_LEASE_PRICE : Text = "An active deployment needs its hourly price";

    // Map operations (transient: function records are non-stable).
    transient let textOps = Map.Make<Text>(Text.compare);

    // Persisted state.
    var instances : Map.Map<Text, ComputeInstance> = textOps.empty();
    var deployments : Map.Map<Text, Deployment> = textOps.empty();
    var instanceCounter : Nat = 0;
    var deploymentCounter : Nat = 0;
    var bridgePrincipal : ?Principal = null;

    func isBridgeOrController(caller: Principal) : Bool {
        if (Principal.isController(caller)) {
            return true;
        };
        switch (bridgePrincipal) {
            case (?b) { Principal.equal(b, caller) };
            case null { false };
        }
    };

    func countActiveInstances(owner: Principal) : Nat {
        var count : Nat = 0;
        for ((_, inst) in textOps.entries(instances)) {
            if (Principal.equal(inst.owner, owner)) {
                switch (inst.status) {
                    case (#terminated) {};
                    case _ { count += 1; };
                };
            };
        };
        count
    };

    func countLiveDeployments(owner: Principal) : Nat {
        var count : Nat = 0;
        for ((_, dep) in textOps.entries(deployments)) {
            if (Principal.equal(dep.owner, owner)) {
                switch (dep.state) {
                    case (#closed or #failed) {};
                    case _ { count += 1; };
                };
            };
        };
        count
    };

    func isFinished(state: DeploymentState) : Bool {
        switch (state) {
            case (#closed or #failed) { true };
            case _ { false };
        }
    };

    // Forget the owner's oldest finished deployment once the history is full.
    func trimFinishedDeployments(owner: Principal) {
        var count : Nat = 0;
        var oldest : ?Deployment = null;
        for ((_, dep) in textOps.entries(deployments)) {
            if (Principal.equal(dep.owner, owner) and isFinished(dep.state)) {
                count += 1;
                oldest := switch (oldest) {
                    case (?seen) { if (dep.createdAt < seen.createdAt) { ?dep } else { ?seen } };
                    case null { ?dep };
                };
            };
        };
        if (count >= MAX_FINISHED_PER_OWNER) {
            switch (oldest) {
                case (?dep) { deployments := textOps.delete(deployments, dep.id) };
                case null {};
            };
        };
    };

    // Forget the owner's oldest terminated instance once the history is full.
    func trimTerminatedInstances(owner: Principal) {
        var count : Nat = 0;
        var oldest : ?ComputeInstance = null;
        for ((_, inst) in textOps.entries(instances)) {
            if (Principal.equal(inst.owner, owner) and inst.status == #terminated) {
                count += 1;
                oldest := switch (oldest) {
                    case (?seen) { if (inst.createdAt < seen.createdAt) { ?inst } else { ?seen } };
                    case null { ?inst };
                };
            };
        };
        if (count >= MAX_FINISHED_PER_OWNER) {
            switch (oldest) {
                case (?inst) { instances := textOps.delete(instances, inst.id) };
                case null {};
            };
        };
    };

    // The only moves a deployment may make. #closed and #failed are final: a late
    // report from the bridge must never revive, and so bill, a finished deployment.
    func canMove(from: DeploymentState, to: DeploymentState) : Bool {
        switch (from, to) {
            case (#pending, #creating or #closing or #closed or #failed) { true };
            case (#creating, #creating or #active or #closing or #closed or #failed) { true };
            case (#active, #active or #updating or #closing or #closed or #failed) { true };
            case (#updating, #updating or #active or #closing or #closed or #failed) { true };
            case (#closing, #closing or #closed or #failed) { true };
            case _ { false };
        }
    };

    func stateName(state: DeploymentState) : Text {
        switch (state) {
            case (#pending) { "pending" };
            case (#creating) { "creating" };
            case (#active) { "active" };
            case (#updating) { "updating" };
            case (#closing) { "closing" };
            case (#closed) { "closed" };
            case (#failed) { "failed" };
        }
    };

    func validateDeploymentRequest(req: DeploymentRequest) : ?Text {
        if (req.project.size() < 2 or req.project.size() > 63) {
            return ?"Project name must be 2-63 characters";
        };
        if (req.image.size() < 3 or req.image.size() > MAX_TEXT_LEN) {
            return ?"Container image reference must be 3-256 characters";
        };
        if (req.cpuMilli < MIN_CPU_MILLI or req.cpuMilli > MAX_CPU_MILLI) {
            return ?"CPU must be between 100m (0.1 vCPU) and 64000m (64 vCPU)";
        };
        if (req.memoryMiB < MIN_MEMORY_MIB or req.memoryMiB > MAX_MEMORY_MIB) {
            return ?"Memory must be between 128 MiB and 512 GiB";
        };
        if (req.storageMiB > MAX_STORAGE_MIB) {
            return ?"Storage cannot exceed 2 TiB";
        };
        if (req.gpuCount > MAX_GPU_COUNT) {
            return ?"GPU count cannot exceed 8 per deployment";
        };
        switch (req.region) {
            case (?region) {
                if (region.size() == 0 or region.size() > MAX_REGION_LEN) {
                    return ?"Region must be 1-32 characters";
                };
            };
            case null {};
        };
        if (req.maxHourlyMicroUsd == 0) {
            return ?"Maximum hourly bid cap must be greater than zero";
        };
        if (req.target == #akash) {
            if (req.cloudHourlyMicroUsd == 0) {
                return ?ERR_NO_CLOUD_PRICE;
            };
            let keepsPromise = req.maxHourlyMicroUsd * PROMISED_CLOUD_DIVISOR <= req.cloudHourlyMicroUsd;
            if (not keepsPromise and not req.acceptSmallerSaving) {
                return ?ERR_CAP_ABOVE_PROMISE;
            };
        };
        null
    };

    // Configure the off-chain Akash bridge principal authorized to reconcile deployment state.
    public shared(msg) func setBridgePrincipal(bridge: Principal) : async Result.Result<(), Text> {
        if (not Principal.isController(msg.caller)) {
            return #err(ERR_NOT_CONTROLLER);
        };
        if (Principal.isAnonymous(bridge)) {
            return #err(ERR_ANONYMOUS);
        };
        bridgePrincipal := ?bridge;
        #ok(())
    };

    public query func getBridgePrincipal() : async ?Principal {
        bridgePrincipal
    };

    // Create a new ICP compute instance. Cycles attached to the call seed its balance.
    public shared(msg) func createInstance(memory: Nat) : async CreateResult {
        if (Principal.isAnonymous(msg.caller)) {
            return #err(ERR_ANONYMOUS);
        };
        if (memory < MIN_MEMORY_BYTES or memory > MAX_MEMORY_BYTES) {
            return #err(ERR_INVALID_MEMORY);
        };
        if (countActiveInstances(msg.caller) >= MAX_INSTANCES_PER_OWNER) {
            return #err(ERR_QUOTA_EXCEEDED);
        };
        trimTerminatedInstances(msg.caller);

        let id = "compute-" # Nat.toText(instanceCounter);
        instanceCounter += 1;
        let now = Time.now();
        // Record only cycles explicitly attached to this creation call, not the canister's whole pool.
        let attachedCycles = Cycles.accept<system>(Cycles.available());

        let instance : ComputeInstance = {
            id = id;
            owner = msg.caller;
            status = #running;
            createdAt = now;
            updatedAt = now;
            cyclesBalance = attachedCycles;
            memory = memory;
        };

        instances := textOps.put(instances, id, instance);
        #ok(instance)
    };

    // Get instance by ID (owner or controller only).
    public shared query(msg) func getInstance(id: Text) : async Result.Result<ComputeInstance, Text> {
        if (Principal.isAnonymous(msg.caller)) {
            return #err(ERR_ANONYMOUS);
        };
        switch (textOps.get(instances, id)) {
            case null { #err(ERR_INSTANCE_NOT_FOUND) };
            case (?inst) {
                if (not Principal.equal(inst.owner, msg.caller) and not Principal.isController(msg.caller)) {
                    return #err(ERR_NOT_AUTHORIZED);
                };
                #ok(inst)
            };
        }
    };

    // List instances owned by caller.
    public shared query(msg) func listInstances() : async [ComputeInstance] {
        if (Principal.isAnonymous(msg.caller)) {
            return [];
        };
        var result : [ComputeInstance] = [];
        for ((_, instance) in textOps.entries(instances)) {
            if (Principal.equal(instance.owner, msg.caller)) {
                result := Array.append(result, [instance]);
            };
        };
        result
    };

    // Stop a running instance (strict state transition: #running -> #stopped).
    public shared(msg) func stopInstance(id: Text) : async Result.Result<(), Text> {
        if (Principal.isAnonymous(msg.caller)) {
            return #err(ERR_ANONYMOUS);
        };
        switch (textOps.get(instances, id)) {
            case null { #err(ERR_INSTANCE_NOT_FOUND) };
            case (?instance) {
                if (not Principal.equal(instance.owner, msg.caller)) {
                    return #err(ERR_NOT_AUTHORIZED);
                };
                switch (instance.status) {
                    case (#running) {
                        let updated = { instance with status = #stopped; updatedAt = Time.now() };
                        instances := textOps.put(instances, id, updated);
                        #ok(())
                    };
                    case (#stopped) { #err("Instance is already stopped") };
                    case (#terminated) { #err("Cannot stop a terminated instance") };
                }
            };
        }
    };

    // Restart a stopped instance (strict state transition: #stopped -> #running).
    public shared(msg) func startInstance(id: Text) : async Result.Result<(), Text> {
        if (Principal.isAnonymous(msg.caller)) {
            return #err(ERR_ANONYMOUS);
        };
        switch (textOps.get(instances, id)) {
            case null { #err(ERR_INSTANCE_NOT_FOUND) };
            case (?instance) {
                if (not Principal.equal(instance.owner, msg.caller)) {
                    return #err(ERR_NOT_AUTHORIZED);
                };
                switch (instance.status) {
                    case (#stopped) {
                        let updated = { instance with status = #running; updatedAt = Time.now() };
                        instances := textOps.put(instances, id, updated);
                        #ok(())
                    };
                    case (#running) { #err("Instance is already running") };
                    case (#terminated) { #err("Cannot restart a terminated instance") };
                }
            };
        }
    };

    // Permanently terminate a running or stopped instance.
    public shared(msg) func terminateInstance(id: Text) : async Result.Result<(), Text> {
        if (Principal.isAnonymous(msg.caller)) {
            return #err(ERR_ANONYMOUS);
        };
        switch (textOps.get(instances, id)) {
            case null { #err(ERR_INSTANCE_NOT_FOUND) };
            case (?instance) {
                if (not Principal.equal(instance.owner, msg.caller)) {
                    return #err(ERR_NOT_AUTHORIZED);
                };
                switch (instance.status) {
                    case (#terminated) { #err("Instance is already terminated") };
                    case _ {
                        let updated = { instance with status = #terminated; updatedAt = Time.now() };
                        instances := textOps.put(instances, id, updated);
                        #ok(())
                    };
                }
            };
        }
    };

    // Request a new containerized deployment (Akash or ICP) with validated specs & bid cap.
    public shared(msg) func requestDeployment(req: DeploymentRequest) : async DeploymentResult {
        if (Principal.isAnonymous(msg.caller)) {
            return #err(ERR_ANONYMOUS);
        };
        switch (validateDeploymentRequest(req)) {
            case (?errMsg) { return #err(errMsg); };
            case null {};
        };
        if (countLiveDeployments(msg.caller) >= MAX_DEPLOYMENTS_PER_OWNER) {
            return #err(ERR_QUOTA_EXCEEDED);
        };
        trimFinishedDeployments(msg.caller);
        let id = "dep-" # Nat.toText(deploymentCounter);
        deploymentCounter += 1;
        let now = Time.now();
        let dep : Deployment = {
            id = id;
            project = req.project;
            owner = msg.caller;
            target = req.target;
            image = req.image;
            cpuMilli = req.cpuMilli;
            memoryMiB = req.memoryMiB;
            storageMiB = req.storageMiB;
            gpuCount = req.gpuCount;
            region = req.region;
            cloudHourlyMicroUsd = req.cloudHourlyMicroUsd;
            maxHourlyMicroUsd = req.maxHourlyMicroUsd;
            acceptSmallerSaving = req.acceptSmallerSaving;
            actualHourlyMicroUsd = null;
            providerUri = null;
            dseq = null;
            state = #pending;
            lastError = null;
            createdAt = now;
            updatedAt = now;
        };
        deployments := textOps.put(deployments, id, dep);
        #ok(dep)
    };

    // List deployments owned by the caller.
    public shared query(msg) func listDeployments() : async [Deployment] {
        if (Principal.isAnonymous(msg.caller)) {
            return [];
        };
        var result : [Deployment] = [];
        for ((_, dep) in textOps.entries(deployments)) {
            if (Principal.equal(dep.owner, msg.caller)) {
                result := Array.append(result, [dep]);
            };
        };
        result
    };

    // Get a single deployment (owner, bridge, or controller only).
    public shared query(msg) func getDeployment(id: Text) : async Result.Result<Deployment, Text> {
        if (Principal.isAnonymous(msg.caller)) {
            return #err(ERR_ANONYMOUS);
        };
        switch (textOps.get(deployments, id)) {
            case null { #err(ERR_DEPLOYMENT_NOT_FOUND) };
            case (?dep) {
                if (not Principal.equal(dep.owner, msg.caller) and not isBridgeOrController(msg.caller)) {
                    return #err(ERR_NOT_AUTHORIZED);
                };
                #ok(dep)
            };
        }
    };

    // Owner requests closing an active/pending deployment.
    public shared(msg) func requestCloseDeployment(id: Text) : async DeploymentResult {
        if (Principal.isAnonymous(msg.caller)) {
            return #err(ERR_ANONYMOUS);
        };
        switch (textOps.get(deployments, id)) {
            case null { #err(ERR_DEPLOYMENT_NOT_FOUND) };
            case (?dep) {
                if (not Principal.equal(dep.owner, msg.caller)) {
                    return #err(ERR_NOT_AUTHORIZED);
                };
                switch (dep.state) {
                    case (#closed or #failed) { return #err("Deployment is already finalized"); };
                    case (#closing) { return #err("Deployment is already closing"); };
                    case _ {
                        let nextState : DeploymentState = switch (dep.dseq) {
                            case null { #closed };
                            case (?_) { #closing };
                        };
                        let updated : Deployment = { dep with state = nextState; updatedAt = Time.now() };
                        deployments := textOps.put(deployments, id, updated);
                        #ok(updated)
                    };
                }
            };
        }
    };

    // Bridge/controller-only reconciliation transition (records Akash dseq, lease URI, actual rate).
    public shared(msg) func transitionDeployment(
        id: Text,
        newState: DeploymentState,
        dseq: ?Text,
        providerUri: ?Text,
        actualHourlyMicroUsd: ?Nat,
        lastError: ?Text
    ) : async DeploymentResult {
        if (not isBridgeOrController(msg.caller)) {
            return #err(ERR_NOT_AUTHORIZED);
        };
        switch (textOps.get(deployments, id)) {
            case null { #err(ERR_DEPLOYMENT_NOT_FOUND) };
            case (?dep) {
                if (not canMove(dep.state, newState)) {
                    return #err("A deployment cannot move from " # stateName(dep.state) # " to " # stateName(newState));
                };
                let hourlyPrice : ?Nat = switch (actualHourlyMicroUsd) {
                    case (?v) { ?v };
                    case null { dep.actualHourlyMicroUsd };
                };
                // Hold every lease to the customer's price limit, and never run one unpriced.
                switch (hourlyPrice) {
                    case (?price) {
                        if (price > dep.maxHourlyMicroUsd) {
                            return #err("Provider lease rate exceeds deployment bid cap");
                        };
                        if (price == 0 and newState == #active) { return #err(ERR_NO_LEASE_PRICE); };
                    };
                    case null {
                        if (newState == #active) { return #err(ERR_NO_LEASE_PRICE); };
                    };
                };
                let updated : Deployment = {
                    dep with
                    state = newState;
                    dseq = switch (dseq) { case (?v) { ?v }; case null { dep.dseq } };
                    providerUri = switch (providerUri) { case (?v) { ?v }; case null { dep.providerUri } };
                    actualHourlyMicroUsd = hourlyPrice;
                    lastError = lastError;
                    updatedAt = Time.now();
                };
                deployments := textOps.put(deployments, id, updated);
                #ok(updated)
            };
        }
    };

    // Get canister cycles balance (controllers only).
    public shared query(msg) func getAvailableCycles() : async Result.Result<Nat, Text> {
        if (not Principal.isController(msg.caller)) {
            return #err(ERR_NOT_CONTROLLER);
        };
        #ok(Cycles.balance())
    };
}
