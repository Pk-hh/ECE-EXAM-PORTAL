/**
 * Firebase Integration & Data Service Layer
 * Strictly uses Cloud Firestore as the single source of truth (no local data fallback).
 * Includes: Papers, Submissions, Violations, Student Access Whitelist, and Timing.
 */

const FirebaseService = (function() {
    "use strict";

    const STORAGE_KEY_CONFIG = "jee_firebase_custom_config";
    const ADMIN_PASS_KEY     = "jee_admin_token";

    // Legacy local data keys to purge so stale browser caches never interfere
    const LEGACY_LOCAL_DATA_KEYS = [
        "jee_custom_papers",
        "jee_custom_submissions",
        "jee_custom_violations",
        "jee_custom_students",
        "jee_deleted_papers",
        "jee_sec_history"
    ];

    let db          = null;
    let auth        = null;
    let isConnected = false;

    // Active Firebase credentials
    const DEFAULT_CONFIG = {
        apiKey:            "AIzaSyB12tjBGWQtZFQXoVPvF-8PAOU327vPTSI",
        authDomain:        "exam-portal-aae95.firebaseapp.com",
        projectId:         "exam-portal-aae95",
        storageBucket:     "exam-portal-aae95.firebasestorage.app",
        messagingSenderId: "416290242542",
        appId:             "1:416290242542:web:1261e38cdc5a09a71698ff",
        measurementId:     "G-EN29Z1SE55"
    };

    // -------------------------------------------------------
    // Internal helpers
    // -------------------------------------------------------
    function purgeLegacyLocalData() {
        try {
            LEGACY_LOCAL_DATA_KEYS.forEach(k => localStorage.removeItem(k));
        } catch(e) {}
    }

    function requireFirestore() {
        if (!isConnected || !db) {
            throw new Error("Firebase Firestore is not connected. Please verify your network and Firebase configuration.");
        }
        return db;
    }

    function getFieldCI(obj, normalizedKeys) {
        if (!obj || typeof obj !== "object") return "";
        for (const k of Object.keys(obj)) {
            const norm = k.toLowerCase().replace(/[^a-z0-9]/g, "");
            if (normalizedKeys.includes(norm) && obj[k] !== undefined && obj[k] !== null && String(obj[k]).trim() !== "") {
                return String(obj[k]).trim();
            }
        }
        return "";
    }

    function resolveStudentName(st) {
        if (!st) return "";
        const raw = getFieldCI(st, ["name", "candidatename", "studentname", "fullname", "displayname", "student"]);
        if (!raw || raw.toUpperCase() === String(st.candidateId || "").trim().toUpperCase()) return "";
        return raw;
    }

    function normalizeStudentRecord(st, docId) {
        const rawId = getFieldCI(st, ["candidateid", "rollno", "rollnumber", "regno", "studentid", "id"]) || docId || "";
        const candidateId = String(rawId).trim().toUpperCase();
        const resolvedName = resolveStudentName({ ...st, candidateId });
        return {
            ...st,
            id: st?.id || docId || candidateId,
            candidateId,
            name: resolvedName
        };
    }

    // -------------------------------------------------------
    // Firebase init — live Firestore only (no offline persistence cache)
    // -------------------------------------------------------
    function initFirebase() {
        purgeLegacyLocalData();

        let config = DEFAULT_CONFIG;
        try {
            const saved = localStorage.getItem(STORAGE_KEY_CONFIG);
            if (saved) {
                const parsed = JSON.parse(saved);
                if (parsed && parsed.projectId && parsed.apiKey) config = parsed;
                else localStorage.setItem(STORAGE_KEY_CONFIG, JSON.stringify(DEFAULT_CONFIG));
            } else {
                localStorage.setItem(STORAGE_KEY_CONFIG, JSON.stringify(DEFAULT_CONFIG));
            }
        } catch(e) { config = DEFAULT_CONFIG; }

        if (typeof firebase === "undefined") {
            console.error("Firebase SDK not loaded — Firebase connection required.");
            isConnected = false;
            return;
        }

        try {
            if (!firebase.apps || firebase.apps.length === 0) {
                firebase.initializeApp(config);
            }
            db   = firebase.firestore();
            auth = firebase.auth();
            isConnected = true;
            console.log("Firebase initialized (live Firestore only) for project:", config.projectId);
            probeFirestore();
        } catch(e) {
            console.error("Firebase init error:", e.message);
            isConnected = false;
        }
    }

    async function probeFirestore() {
        try {
            await db.collection("_probe").doc("ping").get({ source: "server" });
            console.log("Firestore live connection verified.");
        } catch(e) {
            if (e.code === "permission-denied") {
                console.log("Firestore reachable (permission-denied on probe is expected).");
            } else {
                console.warn("Firestore probe warning:", e.message);
            }
        }
    }

    // Auto-init
    initFirebase();

    // -------------------------------------------------------
    // Public API (100% Firebase Firestore)
    // -------------------------------------------------------
    return {
        isOnline: () => isConnected && db !== null,

        getConfig: function() {
            try {
                const saved = localStorage.getItem(STORAGE_KEY_CONFIG);
                if (saved) {
                    const parsed = JSON.parse(saved);
                    if (parsed && parsed.projectId && parsed.apiKey) return parsed;
                }
            } catch(e) {}
            return DEFAULT_CONFIG;
        },

        saveConfig: async function(newConfig) {
            if (!newConfig || !newConfig.projectId || !newConfig.apiKey) {
                return { success: false, message: "Project ID and API Key are required (Firebase-only mode)." };
            }
            localStorage.setItem(STORAGE_KEY_CONFIG, JSON.stringify(newConfig));
            try {
                if (typeof firebase !== "undefined") {
                    if (firebase.apps && firebase.apps.length) {
                        await Promise.all(firebase.apps.map(app => app.delete()));
                    }
                    firebase.initializeApp(newConfig);
                    db = firebase.firestore();
                    auth = firebase.auth();
                    isConnected = true;
                    probeFirestore();
                    return { success: true, message: "Connected to Firebase project: " + newConfig.projectId };
                }
                isConnected = false;
                return { success: false, message: "Firebase SDK not loaded." };
            } catch(e) {
                isConnected = false;
                return { success: false, message: "Firebase connection error: " + e.message };
            }
        },

        resetToDefaultConfig: async function() {
            return await this.saveConfig(DEFAULT_CONFIG);
        },

        // -------------------------------------------------------
        // PAPERS CRUD (Firestore Only)
        // -------------------------------------------------------
        getPapers: async function() {
            const firestore = requireFirestore();
            const snap = await firestore.collection("papers").get({ source: "server" });
            const papers = [];
            snap.forEach(doc => {
                papers.push({ id: doc.id, ...doc.data() });
            });
            papers.sort((a, b) => (Number(a.id) || 0) - (Number(b.id) || 0));
            return papers;
        },

        getPaperById: async function(paperId) {
            const firestore = requireFirestore();
            const doc = await firestore.collection("papers").doc(String(paperId)).get({ source: "server" });
            if (!doc.exists) return null;
            return { id: doc.id, ...doc.data() };
        },

        savePaper: async function(paper) {
            const firestore = requireFirestore();
            const paperIdStr = String(paper.id);
            await firestore.collection("papers").doc(paperIdStr).set(paper, { merge: true });
            console.log("Paper saved to Firestore:", paperIdStr);
            return true;
        },

        deletePaper: async function(paperId) {
            const firestore = requireFirestore();
            const paperIdStr = String(paperId);
            await firestore.collection("papers").doc(paperIdStr).delete();
            console.log("Paper deleted from Firestore:", paperIdStr);
            return true;
        },

        // -------------------------------------------------------
        // SUBMISSIONS CRUD (Firestore Only)
        // -------------------------------------------------------
        saveSubmission: async function(submission) {
            const firestore = requireFirestore();
            submission.id        = submission.id || ("sub_" + Date.now() + "_" + Math.random().toString(36).substr(2, 5));
            submission.timestamp = new Date().toISOString();

            await firestore.collection("submissions").doc(submission.id).set(submission);
            console.log("Submission saved to Firestore:", submission.id);
            return submission;
        },

        updateSubmission: async function(submissionId, updatedData) {
            const firestore = requireFirestore();
            updatedData.updatedAt = new Date().toISOString();
            await firestore.collection("submissions").doc(submissionId).set(updatedData, { merge: true });
            return true;
        },

        deleteSubmission: async function(submissionId) {
            const firestore = requireFirestore();
            await firestore.collection("submissions").doc(submissionId).delete();
            return true;
        },

        getSubmissions: async function() {
            const firestore = requireFirestore();
            const snap = await firestore.collection("submissions").orderBy("timestamp", "desc").limit(200).get({ source: "server" });
            const list = [];
            snap.forEach(doc => list.push({ id: doc.id, ...doc.data() }));
            return list;
        },

        getCandidateSubmissions: async function(candidateId) {
            const cleanId = String(candidateId || "").trim().toUpperCase();
            if (!cleanId) return [];
            const firestore = requireFirestore();
            const snap = await firestore.collection("submissions").where("candidateId", "==", cleanId).get({ source: "server" });
            const list = [];
            snap.forEach(doc => list.push({ id: doc.id, ...doc.data() }));
            list.sort((a, b) => String(b.timestamp || "").localeCompare(String(a.timestamp || "")));
            return list;
        },

        // -------------------------------------------------------
        // VIOLATIONS CRUD (Firestore Only)
        // -------------------------------------------------------
        logViolation: async function(violation) {
            const firestore = requireFirestore();
            violation.id        = "v_" + Date.now() + "_" + Math.random().toString(36).substr(2, 4);
            violation.timestamp = new Date().toISOString();
            await firestore.collection("violations").doc(violation.id).set(violation);
        },

        getViolations: async function() {
            const firestore = requireFirestore();
            const snap = await firestore.collection("violations").orderBy("timestamp", "desc").limit(200).get({ source: "server" });
            const list = [];
            snap.forEach(doc => list.push({ id: doc.id, ...doc.data() }));
            return list;
        },

        clearViolations: async function() {
            const firestore = requireFirestore();
            const snap = await firestore.collection("violations").limit(500).get({ source: "server" });
            const batch = firestore.batch();
            snap.docs.forEach(d => batch.delete(d.ref));
            await batch.commit();
            return true;
        },

        // -------------------------------------------------------
        // STUDENT ACCESS WHITELIST CRUD (Firestore Only)
        // -------------------------------------------------------
        getStudents: async function() {
            const firestore = requireFirestore();
            const snap = await firestore.collection("students").get({ source: "server" });
            const list = [];
            snap.forEach(doc => list.push(normalizeStudentRecord(doc.data(), doc.id)));
            return list;
        },

        saveStudents: async function(studentsList) {
            const firestore = requireFirestore();
            for (const student of studentsList) {
                await firestore.collection("students").doc(String(student.candidateId)).set(student, { merge: true });
            }
            console.log("Student(s) saved to Firestore.");
            return true;
        },

        deleteStudent: async function(candidateId) {
            const firestore = requireFirestore();
            await firestore.collection("students").doc(String(candidateId)).delete();
            return true;
        },

        clearStudents: async function() {
            const firestore = requireFirestore();
            const snap = await firestore.collection("students").limit(500).get({ source: "server" });
            const batch = firestore.batch();
            snap.docs.forEach(d => batch.delete(d.ref));
            await batch.commit();
            return true;
        },

        verifyCandidateId: async function(candidateId) {
            const cleanId = String(candidateId || "").trim().toUpperCase();
            if (!cleanId || cleanId.length < 3 || cleanId === "JEEPREMIUM" || cleanId === "ADMIN" || cleanId === "ADMIN123") {
                return { verified: false, reason: "Please enter a valid Student Roll Number / Candidate ID." };
            }

            const students = await this.getStudents();
            if (students.length > 0) {
                const matched = students.find(s => String(s.candidateId).trim().toUpperCase() === cleanId);
                if (!matched) {
                    return {
                        verified: false,
                        reason: `Roll Number "${cleanId}" is not registered in the authorized student whitelist. Please contact your ECE coordinator.`
                    };
                }
                const resolvedName = resolveStudentName(matched);
                return {
                    verified: true,
                    student: { ...matched, candidateId: cleanId, name: resolvedName },
                    whitelistEnforced: true
                };
            }

            // No whitelist configured in Firestore yet: allow Roll No identification for public/PIN papers
            return {
                verified: true,
                student: { candidateId: cleanId, name: "", allowedPapers: "ALL", batch: "ECE" },
                whitelistEnforced: false
            };
        },

        isCandidateAuthorizedForPaper: async function(candidateId, paper) {
            if (!paper) return { authorized: true };

            const accessMode = paper.accessMode || "PUBLIC";
            if (accessMode === "PUBLIC") return { authorized: true };

            if (accessMode === "PIN_PROTECTED") {
                return { authorized: false, requiresPin: true, pin: paper.accessPin || "" };
            }

            if (accessMode === "WHITELIST") {
                const cleanId = String(candidateId || "").trim().toUpperCase();
                if (!cleanId) return { authorized: false, reason: "Please enter your Candidate ID / Roll Number." };

                // Check paper's inline allowed candidates list first
                if (paper.allowedCandidates && paper.allowedCandidates.length > 0) {
                    const inPaperList = paper.allowedCandidates.some(id => String(id).trim().toUpperCase() === cleanId);
                    if (inPaperList) return { authorized: true };
                }

                // Check Firestore students whitelist
                const students = await this.getStudents();
                const matchedStudent = students.find(s => String(s.candidateId).trim().toUpperCase() === cleanId);
                if (matchedStudent) {
                    const allowed = String(matchedStudent.allowedPapers || "ALL").trim().toUpperCase();
                    if (allowed === "ALL" || allowed.split(",").map(x => x.trim()).includes(String(paper.id))) {
                        return { authorized: true, student: matchedStudent };
                    }
                }

                return { authorized: false, reason: `Candidate ID "${candidateId}" is not authorized for Paper ${paper.id}.` };
            }

            return { authorized: true };
        },

        // -------------------------------------------------------
        // ADMIN AUTH UTILITIES
        // -------------------------------------------------------
        isAdminLoggedIn: function() {
            return sessionStorage.getItem(ADMIN_PASS_KEY) === "true";
        },

        loginAdmin: function(passcode) {
            const customPin = localStorage.getItem("jee_admin_pin");
            const expectedPin = customPin || "admin123";
            if (passcode === expectedPin) {
                sessionStorage.setItem(ADMIN_PASS_KEY, "true");
                return true;
            }
            return false;
        },

        logoutAdmin: function() {
            sessionStorage.removeItem(ADMIN_PASS_KEY);
        },

        diagnose: function() {
            console.group("=== FirebaseService Diagnostics (Firebase-Only Mode) ===");
            console.log("isOnline()       :", this.isOnline());
            console.log("isConnected      :", isConnected);
            console.log("db               :", db !== null ? "initialized" : "null");
            console.log("firebase defined :", typeof firebase !== "undefined");
            console.groupEnd();
        }
    };
})();
