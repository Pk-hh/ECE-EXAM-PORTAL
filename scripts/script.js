(function() {
    "use strict";

    // 1. OBFUSCATION UTILS
    const SALT = "JEESECURE_2025_SALT_";
    const obfuscate = (str) => {
        try {
            return btoa(unescape(encodeURIComponent(SALT + String(str || ''))));
        } catch(e) {
            return "OBF_" + encodeURIComponent(String(str || ''));
        }
    };
    const deobfuscate = (str) => {
        try {
            if (!str) return '';
            const s = String(str);
            if (s.startsWith("OBF_")) return decodeURIComponent(s.replace("OBF_", ""));
            return decodeURIComponent(escape(atob(s))).replace(SALT, '');
        } catch(e) {
            return String(str || '');
        }
    };

    // 2. PAPER LOADER (Firebase-Only)
    let FIREBASE_PAPERS = [];

    async function syncPapersFromFirebase() {
        if (typeof FirebaseService === 'undefined') return [];
        FIREBASE_PAPERS = await FirebaseService.getPapers();
        return FIREBASE_PAPERS;
    }

    function generatePaperByID(paperId) {
        return (FIREBASE_PAPERS || []).find(p => String(p.id) === String(paperId)) || null;
    }

    // 3. STUDENT VERIFICATION & EXAM STATE
    const RESERVED_IDS = ["JEEPREMIUM", "ADMIN", "ADMIN123"];
    let CURRENT_CANDIDATE_ID = "";
    let CURRENT_STUDENT_PROFILE = null;
    try {
        localStorage.removeItem("jee_candidate_id");
        localStorage.removeItem("jee_student_name");
        localStorage.removeItem("jee_sec_session");
        const storedId = (sessionStorage.getItem("jee_candidate_id") || "").trim().toUpperCase();
        if (storedId && !RESERVED_IDS.includes(storedId)) {
            CURRENT_CANDIDATE_ID = storedId;
        } else if (RESERVED_IDS.includes(storedId)) {
            sessionStorage.removeItem("jee_candidate_id");
        }
    } catch(e) {}

    let QUESTION_PACE_INTERVAL = null;
    let QUESTION_TIME_SPENT = 0;
    let IS_FINISHING_EXAM = false;
    let PENDING_SUBMISSION_PROMISE = null;

    const STATE = {
        paper: null,
        tempPaper: null,
        sectionIndex: 0,
        questionGlobalIndex: 0,
        answers: {},
        timeRemaining: 0,
        timerInterval: null,
        flatQuestions: [],
        warnings: 0,
        fontSize: 1
    };
    Object.seal(STATE);

    const CONFIG = { marksCorrect: 4, marksWrong: -1, marksUnattempted: 0, maxWarnings: 3 };
    Object.freeze(CONFIG);

    const SESSION_KEY = 'jee_sec_session';

    // 4. SECURITY UTILITIES
    const Security = {
        init: function() {
            window.JEE_SCORE = 0;
            window.DEBUG_MODE = false;
        },
        encryptStorage: function(data) {
            return obfuscate(JSON.stringify(data));
        },
        decryptStorage: function(rawStr) {
            try {
                if (!rawStr) return null;
                return JSON.parse(deobfuscate(rawStr));
            } catch(e) {
                try { return JSON.parse(rawStr); } catch(err) { return null; }
            }
        }
    };

    // 5. SCIENTIFIC CALCULATOR (DEG/RAD, INV, Memory, Safe Expression Parser)
    const CALC_STATE = {
        expr: "",
        lastAnswer: 0,
        memory: 0,
        degMode: true,
        invMode: false,
        justEvaluated: false
    };

    const CALC_KEY_DEFS = [
        { id: 'mode', label: 'DEG', style: 'mode' },
        { id: 'inv',  label: 'INV', style: 'mode' },
        { id: 'MC',   label: 'MC',  style: 'mem' },
        { id: 'MR',   label: 'MR',  style: 'mem' },
        { id: 'M+',   label: 'M+',  style: 'mem' },

        { id: 'sin',  label: 'sin', invLabel: 'sin⁻¹', style: 'sci' },
        { id: 'cos',  label: 'cos', invLabel: 'cos⁻¹', style: 'sci' },
        { id: 'tan',  label: 'tan', invLabel: 'tan⁻¹', style: 'sci' },
        { id: 'ln',   label: 'ln',  invLabel: 'eˣ',    style: 'sci' },
        { id: 'log',  label: 'log', invLabel: '10ˣ',   style: 'sci' },

        { id: 'sqrt', label: '√',   invLabel: 'x²',    style: 'sci' },
        { id: '^',    label: 'xʸ',  invLabel: 'x³',    style: 'sci' },
        { id: 'invx', label: '1/x', style: 'sci' },
        { id: '!',    label: 'n!',  style: 'sci' },
        { id: 'π',    label: 'π',   style: 'sci' },

        { id: '(',    label: '(',   style: 'sci' },
        { id: ')',    label: ')',   style: 'sci' },
        { id: 'e',    label: 'e',   style: 'sci' },
        { id: 'DEL',  label: '⌫',   style: 'danger' },
        { id: 'AC',   label: 'AC',  style: 'danger' },

        { id: '7',    label: '7',   style: 'num' },
        { id: '8',    label: '8',   style: 'num' },
        { id: '9',    label: '9',   style: 'num' },
        { id: '%',    label: '%',   style: 'op' },
        { id: '/',    label: '÷',   style: 'op' },

        { id: '4',    label: '4',   style: 'num' },
        { id: '5',    label: '5',   style: 'num' },
        { id: '6',    label: '6',   style: 'num' },
        { id: '*',    label: '×',   style: 'op' },
        { id: '-',    label: '−',   style: 'op' },

        { id: '1',    label: '1',   style: 'num' },
        { id: '2',    label: '2',   style: 'num' },
        { id: '3',    label: '3',   style: 'num' },
        { id: '+',    label: '+',   style: 'op' },
        { id: 'Ans',  label: 'Ans', style: 'sci' },

        { id: '±',    label: '±',   style: 'num' },
        { id: '0',    label: '0',   style: 'num' },
        { id: '.',    label: '.',   style: 'num' },
        { id: 'EE',   label: 'EXP', style: 'sci' },
        { id: '=',    label: '=',   style: 'eq' }
    ];

    function getCalcKeyClass(def) {
        if (def.style === 'eq') return 'calc-key bg-emerald-600 text-white font-black';
        if (def.style === 'danger') return 'calc-key bg-red-600/85 text-white';
        if (def.style === 'op') return 'calc-key bg-amber-600/90 text-white text-sm';
        if (def.style === 'mode') return 'calc-key bg-indigo-600/80 text-indigo-100 text-[11px] font-mono';
        if (def.style === 'mem') return 'calc-key bg-slate-800 text-amber-300 text-[11px] font-mono';
        if (def.style === 'sci') return 'calc-key bg-slate-800 text-sky-300 text-[11px]';
        return 'calc-key bg-slate-700 text-white text-sm';
    }

    function renderCalculatorKeys() {
        const calcGrid = document.getElementById('calc-keys');
        if (!calcGrid) return;
        calcGrid.innerHTML = '';

        CALC_KEY_DEFS.forEach(def => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = getCalcKeyClass(def);
            if (def.id === 'mode') {
                btn.innerText = CALC_STATE.degMode ? 'DEG' : 'RAD';
                btn.classList.toggle('ring-1', true);
                btn.classList.toggle('ring-blue-400', true);
            } else if (def.id === 'inv') {
                btn.innerText = 'INV';
                if (CALC_STATE.invMode) {
                    btn.className = 'calc-key bg-blue-600 text-white text-[11px] font-mono ring-1 ring-blue-300';
                }
            } else {
                btn.innerText = (CALC_STATE.invMode && def.invLabel) ? def.invLabel : def.label;
            }
            btn.onclick = () => calcInput(def.id);
            calcGrid.appendChild(btn);
        });

        const modeBadge = document.getElementById('calc-mode-badge');
        if (modeBadge) modeBadge.innerText = CALC_STATE.degMode ? 'DEG' : 'RAD';
        const memBadge = document.getElementById('calc-mem-badge');
        if (memBadge) memBadge.classList.toggle('hidden', CALC_STATE.memory === 0);
    }

    function populateCalculator() {
        try {
            renderCalculatorKeys();
            setupCalculatorDrag();
        } catch(e) {
            console.warn("populateCalculator error:", e);
        }
    }

    function formatCalcNumber(num) {
        if (!Number.isFinite(num)) return "Error";
        if (Object.is(num, -0) || Math.abs(num) < 1e-12) return "0";
        if (Math.abs(num) >= 1e10 || (Math.abs(num) > 0 && Math.abs(num) < 1e-6)) {
            return Number(num.toPrecision(8)).toExponential();
        }
        return String(Number(num.toPrecision(10)));
    }

    function tokenizeCalcExpr(raw) {
        const tokens = [];
        let i = 0;
        const s = raw.replace(/\s+/g, '');
        while (i < s.length) {
            const ch = s[i];
            if (/[0-9.]/.test(ch)) {
                let numStr = '';
                while (i < s.length && /[0-9.]/.test(s[i])) numStr += s[i++];
                // Scientific notation via uppercase E (e.g. 1.5E-6 or 2E3)
                if (i < s.length && s[i] === 'E') {
                    const next = s[i + 1];
                    const next2 = s[i + 2];
                    if ((next && /[0-9]/.test(next)) || ((next === '+' || next === '-') && next2 && /[0-9]/.test(next2))) {
                        numStr += 'e';
                        i++;
                        if (s[i] === '+' || s[i] === '-') numStr += s[i++];
                        while (i < s.length && /[0-9]/.test(s[i])) numStr += s[i++];
                    }
                }
                const val = Number(numStr);
                if (Number.isNaN(val)) throw new Error("Invalid number");
                tokens.push({ type: 'num', value: val });
                continue;
            }
            if (ch === 'π') {
                tokens.push({ type: 'num', value: Math.PI });
                i++;
                continue;
            }
            if (/[a-zA-Z]/.test(ch)) {
                let id = '';
                while (i < s.length && /[a-zA-Z]/.test(s[i])) id += s[i++];
                if (id === 'e') {
                    tokens.push({ type: 'num', value: Math.E });
                } else if (id === 'Ans') {
                    tokens.push({ type: 'num', value: CALC_STATE.lastAnswer });
                } else {
                    tokens.push({ type: 'fn', value: id });
                }
                continue;
            }
            if ('+-*/^()%!'.includes(ch)) {
                tokens.push({ type: ch === '(' || ch === ')' ? 'paren' : 'op', value: ch });
                i++;
                continue;
            }
            throw new Error("Unexpected char: " + ch);
        }

        // Insert implicit multiplication (e.g. 2π, 2(3), )(, 3sin(30))
        const out = [];
        for (let j = 0; j < tokens.length; j++) {
            const cur = tokens[j];
            const prev = out[out.length - 1];
            if (prev) {
                const prevIsVal = prev.type === 'num' || (prev.type === 'paren' && prev.value === ')') || (prev.type === 'op' && (prev.value === '!' || prev.value === '%'));
                const curStartsVal = cur.type === 'num' || cur.type === 'fn' || (cur.type === 'paren' && cur.value === '(');
                if (prevIsVal && curStartsVal) {
                    out.push({ type: 'op', value: '*' });
                }
            }
            out.push(cur);
        }
        return out;
    }

    function evaluateCalcExpression(rawExpr) {
        if (!rawExpr) return 0;
        // Auto-balance open parentheses
        let expr = rawExpr;
        const opens = (expr.match(/\(/g) || []).length;
        const closes = (expr.match(/\)/g) || []).length;
        if (opens > closes) expr += ')'.repeat(opens - closes);

        const tokens = tokenizeCalcExpr(expr);
        let pos = 0;
        const peek = () => tokens[pos];
        const consume = () => tokens[pos++];

        function parseExpression() {
            let left = parseTerm();
            while (peek() && peek().type === 'op' && (peek().value === '+' || peek().value === '-')) {
                const op = consume().value;
                const right = parseTerm();
                left = op === '+' ? left + right : left - right;
            }
            return left;
        }

        function parseTerm() {
            let left = parsePower();
            while (peek() && peek().type === 'op' && (peek().value === '*' || peek().value === '/')) {
                const op = consume().value;
                const right = parsePower();
                if (op === '/') {
                    if (right === 0) throw new Error("Division by zero");
                    left = left / right;
                } else {
                    left = left * right;
                }
            }
            return left;
        }

        function parsePower() {
            let left = parseUnary();
            if (peek() && peek().type === 'op' && peek().value === '^') {
                consume();
                const right = parsePower(); // right-associative
                left = Math.pow(left, right);
            }
            return left;
        }

        function parseUnary() {
            if (peek() && peek().type === 'op' && (peek().value === '+' || peek().value === '-')) {
                const op = consume().value;
                const val = parseUnary();
                return op === '-' ? -val : val;
            }
            return parsePostfix();
        }

        function factorial(n) {
            if (n < 0 || !Number.isInteger(n) || n > 170) throw new Error("Domain error");
            let r = 1;
            for (let k = 2; k <= n; k++) r *= k;
            return r;
        }

        function applyFunc(name, x) {
            const toRad = (deg) => (deg * Math.PI) / 180;
            const toDeg = (rad) => (rad * 180) / Math.PI;
            switch (name) {
                case 'sin': {
                    if (CALC_STATE.degMode) {
                        const mod = ((x % 360) + 360) % 360;
                        if (mod === 0 || mod === 180) return 0;
                        if (mod === 30 || mod === 150) return 0.5;
                        if (mod === 210 || mod === 330) return -0.5;
                        return Math.sin(toRad(x));
                    }
                    return Math.sin(x);
                }
                case 'cos': {
                    if (CALC_STATE.degMode) {
                        const mod = ((x % 360) + 360) % 360;
                        if (mod === 90 || mod === 270) return 0;
                        if (mod === 60 || mod === 300) return 0.5;
                        if (mod === 120 || mod === 240) return -0.5;
                        return Math.cos(toRad(x));
                    }
                    return Math.cos(x);
                }
                case 'tan': {
                    if (CALC_STATE.degMode) {
                        const mod = ((x % 180) + 180) % 180;
                        if (mod === 90) throw new Error("Undefined");
                        if (mod === 45) return 1;
                        if (mod === 135) return -1;
                        return Math.tan(toRad(x));
                    }
                    return Math.tan(x);
                }
                case 'asin': {
                    if (x < -1 || x > 1) throw new Error("Domain error");
                    const r = Math.asin(x);
                    return CALC_STATE.degMode ? toDeg(r) : r;
                }
                case 'acos': {
                    if (x < -1 || x > 1) throw new Error("Domain error");
                    const r = Math.acos(x);
                    return CALC_STATE.degMode ? toDeg(r) : r;
                }
                case 'atan': {
                    const r = Math.atan(x);
                    return CALC_STATE.degMode ? toDeg(r) : r;
                }
                case 'ln':
                    if (x <= 0) throw new Error("Domain error");
                    return Math.log(x);
                case 'log':
                    if (x <= 0) throw new Error("Domain error");
                    return Math.log10(x);
                case 'sqrt':
                    if (x < 0) throw new Error("Domain error");
                    return Math.sqrt(x);
                case 'exp':
                    return Math.exp(x);
                case 'abs':
                    return Math.abs(x);
                default:
                    throw new Error("Unknown fn: " + name);
            }
        }

        function parsePostfix() {
            let val = parsePrimary();
            while (peek() && peek().type === 'op' && (peek().value === '!' || peek().value === '%')) {
                const op = consume().value;
                val = op === '!' ? factorial(val) : val / 100;
            }
            return val;
        }

        function parsePrimary() {
            const t = peek();
            if (!t) throw new Error("Unexpected end");
            if (t.type === 'num') {
                consume();
                return t.value;
            }
            if (t.type === 'fn') {
                const fnName = consume().value;
                if (peek() && peek().type === 'paren' && peek().value === '(') {
                    consume();
                    const arg = parseExpression();
                    if (!peek() || peek().value !== ')') throw new Error("Missing )");
                    consume();
                    return applyFunc(fnName, arg);
                }
                const arg = parseUnary();
                return applyFunc(fnName, arg);
            }
            if (t.type === 'paren' && t.value === '(') {
                consume();
                const val = parseExpression();
                if (!peek() || peek().value !== ')') throw new Error("Missing )");
                consume();
                return val;
            }
            throw new Error("Syntax error");
        }

        const result = parseExpression();
        if (pos < tokens.length) throw new Error("Unexpected token");
        return result;
    }

    function updateCalcDisplays(mainText, exprText) {
        const display = document.getElementById('calc-display');
        const exprEl = document.getElementById('calc-expr-display');
        if (display) display.value = mainText;
        if (exprEl && exprText !== undefined) exprEl.innerText = exprText;
    }

    function calcInput(id) {
        if (id === 'mode') {
            CALC_STATE.degMode = !CALC_STATE.degMode;
            renderCalculatorKeys();
            return;
        }
        if (id === 'inv') {
            CALC_STATE.invMode = !CALC_STATE.invMode;
            renderCalculatorKeys();
            return;
        }
        if (id === 'AC') {
            CALC_STATE.expr = "";
            CALC_STATE.justEvaluated = false;
            updateCalcDisplays("0", "");
            return;
        }
        if (id === 'DEL') {
            if (CALC_STATE.justEvaluated) {
                CALC_STATE.expr = "";
                CALC_STATE.justEvaluated = false;
                updateCalcDisplays("0", "");
                return;
            }
            const multiTokens = ['asin(', 'acos(', 'atan(', 'sqrt(', 'sin(', 'cos(', 'tan(', 'log(', 'ln(', 'exp(', 'Ans'];
            const matched = multiTokens.find(tok => CALC_STATE.expr.endsWith(tok));
            if (matched) {
                CALC_STATE.expr = CALC_STATE.expr.slice(0, -matched.length);
            } else {
                CALC_STATE.expr = CALC_STATE.expr.slice(0, -1);
            }
            updateCalcDisplays(CALC_STATE.expr || "0");
            return;
        }
        if (id === 'MC') {
            CALC_STATE.memory = 0;
            renderCalculatorKeys();
            return;
        }
        if (id === 'MR') {
            const memStr = formatCalcNumber(CALC_STATE.memory);
            if (CALC_STATE.justEvaluated) CALC_STATE.expr = "";
            CALC_STATE.justEvaluated = false;
            CALC_STATE.expr += memStr;
            updateCalcDisplays(CALC_STATE.expr || "0");
            return;
        }
        if (id === 'M+') {
            try {
                const curVal = CALC_STATE.expr ? evaluateCalcExpression(CALC_STATE.expr) : CALC_STATE.lastAnswer;
                if (Number.isFinite(curVal)) {
                    CALC_STATE.memory += curVal;
                    renderCalculatorKeys();
                }
            } catch(e) {}
            return;
        }

        if (id === '=') {
            if (!CALC_STATE.expr) return;
            try {
                const res = evaluateCalcExpression(CALC_STATE.expr);
                const formatted = formatCalcNumber(res);
                if (formatted === "Error") {
                    updateCalcDisplays("Error", CALC_STATE.expr);
                    CALC_STATE.expr = "";
                } else {
                    CALC_STATE.lastAnswer = res;
                    updateCalcDisplays(formatted, `${CALC_STATE.expr} =`);
                    CALC_STATE.expr = formatted;
                    CALC_STATE.justEvaluated = true;
                }
            } catch(e) {
                updateCalcDisplays("Error", CALC_STATE.expr);
                CALC_STATE.expr = "";
                CALC_STATE.justEvaluated = false;
            }
            return;
        }

        // Handle INV variants
        let insert = id;
        if (CALC_STATE.invMode) {
            if (id === 'sin') insert = 'asin(';
            else if (id === 'cos') insert = 'acos(';
            else if (id === 'tan') insert = 'atan(';
            else if (id === 'ln') insert = 'exp(';
            else if (id === 'log') insert = '10^(';
            else if (id === 'sqrt') insert = '^2';
            else if (id === '^') insert = '^3';
        } else {
            if (['sin', 'cos', 'tan', 'ln', 'log', 'sqrt'].includes(id)) insert = id + '(';
        }

        if (id === 'invx') {
            if (CALC_STATE.expr) {
                CALC_STATE.expr = `1/(${CALC_STATE.expr})`;
            } else {
                CALC_STATE.expr = '1/(';
            }
            CALC_STATE.justEvaluated = false;
            updateCalcDisplays(CALC_STATE.expr);
            return;
        }

        if (id === '±') {
            if (!CALC_STATE.expr) {
                CALC_STATE.expr = '-';
            } else if (CALC_STATE.expr.startsWith('-')) {
                CALC_STATE.expr = CALC_STATE.expr.slice(1);
            } else {
                CALC_STATE.expr = `-(${CALC_STATE.expr})`;
            }
            CALC_STATE.justEvaluated = false;
            updateCalcDisplays(CALC_STATE.expr);
            return;
        }

        if (id === 'EE') {
            insert = CALC_STATE.expr && /[0-9)]$/.test(CALC_STATE.expr) ? 'E' : '1E';
        }

        const isBinaryOrPostfix = ['+', '-', '*', '/', '^', '!', '%', '^2', '^3'].includes(insert);
        if (CALC_STATE.justEvaluated) {
            if (!isBinaryOrPostfix) {
                CALC_STATE.expr = "";
            }
            CALC_STATE.justEvaluated = false;
        }

        CALC_STATE.expr += insert;
        updateCalcDisplays(CALC_STATE.expr || "0");
    }

    // 6. INITIALIZATION
    async function bootstrapApp() {
        Security.init();
        setupEventListeners();
        populateCalculator();

        window.addEventListener('resize', () => checkOrientation());
        window.addEventListener('beforeunload', (e) => {
            const examScreen = document.getElementById('screen-exam');
            if (examScreen && !examScreen.classList.contains('hidden')) {
                e.preventDefault();
                e.returnValue = '';
            }
        });

        // Sync latest papers strictly from Firebase Firestore before rendering
        try {
            await syncPapersFromFirebase();
        } catch(e) {
            console.error("Initial Firebase paper sync error:", e);
        }

        // Verify stored candidate ID if present
        if (CURRENT_CANDIDATE_ID) {
            await verifyAndActivateStudent(CURRENT_CANDIDATE_ID, { silent: true });
        } else {
            showVerificationGate();
        }

        checkPreviousSession();
    }

    // 7. EVENT LISTENERS
    function safeBind(id, event, handler) {
        const el = document.getElementById(id);
        if (el) el.addEventListener(event, handler);
    }

    function setupEventListeners() {
        const fsBtn = document.getElementById('btn-go-fullscreen');
        if (fsBtn) {
            fsBtn.onclick = () => {
                if (!document.fullscreenElement) {
                    document.documentElement.requestFullscreen().catch(e => console.error(e));
                    fsBtn.innerHTML = '<i class="fas fa-compress text-blue-400 text-[11px]"></i><span class="hidden sm:inline">Exit Fullscreen</span>';
                } else {
                    if (document.exitFullscreen) document.exitFullscreen();
                    fsBtn.innerHTML = '<i class="fas fa-expand text-blue-400 text-[11px]"></i><span class="hidden sm:inline">Fullscreen</span>';
                }
            };
        }

        safeBind('resume-alert', 'click', resumeExamSession);

        const closeInst = () => {
            const scInst = document.getElementById('screen-instructions');
            const scSetup = document.getElementById('screen-setup');
            if (scInst) scInst.classList.add('hidden');
            if (scSetup) scSetup.classList.remove('hidden');
        };
        safeBind('btn-close-inst', 'click', closeInst);
        safeBind('btn-close-inst-bottom', 'click', closeInst);
        safeBind('btn-start-exam', 'click', confirmInstructions);

        safeBind('btn-toggle-calc', 'click', toggleCalculator);
        safeBind('btn-mob-calc', 'click', toggleCalculator);
        safeBind('btn-close-calc', 'click', toggleCalculator);

        safeBind('btn-show-qp', 'click', showQuestionPaper);
        safeBind('btn-mob-qp', 'click', showQuestionPaper);
        safeBind('btn-close-qp', 'click', () => {
            const modal = document.getElementById('modal-qp');
            if (modal) modal.classList.add('hidden');
        });

        safeBind('btn-font-inc', 'click', () => resizeFont(1));
        safeBind('btn-font-dec', 'click', () => resizeFont(-1));

        safeBind('btn-mobile-menu', 'click', () => {
            const mob = document.getElementById('mobile-menu');
            if (mob) mob.classList.toggle('hidden');
        });
        safeBind('btn-palette-mob', 'click', togglePaletteMobile);
        safeBind('palette-backdrop', 'click', togglePaletteMobile);
        safeBind('btn-close-palette', 'click', togglePaletteMobile);

        safeBind('btn-prev', 'click', prevQuestion);
        safeBind('btn-next', 'click', saveAndNext);
        safeBind('btn-clear', 'click', clearResponse);
        safeBind('btn-review', 'click', markForReview);

        safeBind('btn-submit-main', 'click', requestManualSubmit);
        safeBind('btn-cancel-submit', 'click', () => {
            const modal = document.getElementById('modal-submit');
            if (modal) modal.classList.add('hidden');
        });
        safeBind('btn-confirm-submit', 'click', () => finishExam({ auto: false }));

        safeBind('btn-retake', 'click', retakeTest);
        safeBind('btn-home', 'click', clearSessionAndHome);
        safeBind('btn-resume-warning', 'click', resumeExam);
        safeBind('lightbox-modal', 'click', closeLightbox);
        safeBind('btn-close-lightbox', 'click', closeLightbox);

        // Verification Gate Form
        const formGate = document.getElementById('form-gate-candidate-id');
        if (formGate) {
            formGate.onsubmit = async (e) => {
                e.preventDefault();
                const input = document.getElementById('gate-input-candidate-id');
                const enteredId = input ? input.value.trim().toUpperCase() : '';
                await verifyAndActivateStudent(enteredId, { silent: false, source: 'gate' });
            };
        }

        // Candidate ID Switcher Modal
        safeBind('btn-candidate-badge', 'click', openCandidateIdModal);
        safeBind('btn-candidate-logout', 'click', logoutCandidate);

        const formCandidateId = document.getElementById('form-candidate-id');
        if (formCandidateId) {
            formCandidateId.onsubmit = async (e) => {
                e.preventDefault();
                const input = document.getElementById('input-candidate-id');
                const enteredId = input ? input.value.trim().toUpperCase() : '';
                await verifyAndActivateStudent(enteredId, { silent: false, source: 'modal' });
            };
        }

        safeBind('btn-cancel-candidate-id', 'click', () => {
            const modal = document.getElementById('modal-candidate-id');
            if (modal) modal.classList.add('hidden');
        });

        safeBind('btn-cancel-paper-access', 'click', () => {
            const modal = document.getElementById('modal-paper-access');
            if (modal) modal.classList.add('hidden');
        });

        const formPaperAccess = document.getElementById('form-paper-access');
        if (formPaperAccess) {
            formPaperAccess.onsubmit = handlePaperAccessSubmit;
        }
    }

    // 8. STUDENT VERIFICATION LOGIC
    function showVerificationGate(errorMsg) {
        CURRENT_CANDIDATE_ID = "";
        CURRENT_STUDENT_PROFILE = null;
        try {
            sessionStorage.removeItem("jee_candidate_id");
            localStorage.removeItem("jee_candidate_id");
            localStorage.removeItem("jee_student_name");
        } catch(e) {}

        const gate = document.getElementById('student-auth-gate');
        const papersSec = document.getElementById('student-papers-section');
        const badge = document.getElementById('btn-candidate-badge');
        const logoutBtn = document.getElementById('btn-candidate-logout');
        const statusEl = document.getElementById('meta-student-status');
        const papersCountEl = document.getElementById('meta-papers-count');
        const errBox = document.getElementById('gate-auth-error');

        if (gate) gate.classList.remove('hidden');
        if (papersSec) papersSec.classList.add('hidden');
        if (badge) badge.classList.add('hidden');
        if (logoutBtn) logoutBtn.classList.add('hidden');
        if (statusEl) {
            statusEl.innerText = 'Verify';
            statusEl.className = 'text-lg md:text-xl font-black text-amber-400 font-mono';
        }
        if (papersCountEl) papersCountEl.innerText = '—';

        if (errBox) {
            if (errorMsg) {
                errBox.innerText = errorMsg;
                errBox.classList.remove('hidden');
            } else {
                errBox.classList.add('hidden');
            }
        }
        checkPreviousSession();
    }

    async function syncStudentProfileFromFirebase() {
        const cleanId = String(CURRENT_CANDIDATE_ID || '').trim().toUpperCase();
        if (!cleanId || typeof FirebaseService === 'undefined') return;
        try {
            const students = await FirebaseService.getStudents();
            const matched = students.find(s => String(s.candidateId).trim().toUpperCase() === cleanId);
            if (matched) {
                CURRENT_STUDENT_PROFILE = matched;
                updateCandidateIdDisplay();
            }
        } catch(e) {}
    }

    async function verifyAndActivateStudent(candidateId, { silent = false, source = 'gate' } = {}) {
        const cleanId = String(candidateId || '').trim().toUpperCase();
        const errElId = source === 'modal' ? 'modal-candidate-error' : 'gate-auth-error';
        const btnElId = source === 'modal' ? 'btn-save-candidate-id' : 'btn-gate-verify';

        const errBox = document.getElementById(errElId);
        const btn = document.getElementById(btnElId);

        if (errBox) errBox.classList.add('hidden');
        if (btn && !silent) {
            btn.disabled = true;
            btn.dataset.origText = btn.innerHTML;
            btn.innerHTML = '<i class="fas fa-spinner fa-spin mr-1.5"></i>Verifying...';
        }

        try {
            let result = { verified: false, reason: 'Verification service unavailable.' };
            if (typeof FirebaseService !== 'undefined') {
                result = await FirebaseService.verifyCandidateId(cleanId);
            }

            if (!result.verified) {
                if (silent) {
                    showVerificationGate();
                } else if (errBox) {
                    errBox.innerText = result.reason || 'Invalid Roll Number / Candidate ID.';
                    errBox.classList.remove('hidden');
                }
                return false;
            }

            CURRENT_CANDIDATE_ID = result.student.candidateId;
            CURRENT_STUDENT_PROFILE = result.student;
            try { sessionStorage.setItem("jee_candidate_id", CURRENT_CANDIDATE_ID); } catch(e) {}

            const gate = document.getElementById('student-auth-gate');
            const papersSec = document.getElementById('student-papers-section');
            const badge = document.getElementById('btn-candidate-badge');
            const logoutBtn = document.getElementById('btn-candidate-logout');
            const statusEl = document.getElementById('meta-student-status');
            const greetingEl = document.getElementById('verified-student-greeting');

            if (gate) gate.classList.add('hidden');
            if (papersSec) papersSec.classList.remove('hidden');
            if (badge) badge.classList.remove('hidden');
            if (logoutBtn) logoutBtn.classList.remove('hidden');
            if (statusEl) {
                statusEl.innerText = 'Verified';
                statusEl.className = 'text-lg md:text-xl font-black text-emerald-400 font-mono';
            }
            if (greetingEl) {
                const sName = getResolvedStudentName();
                const namePart = sName ? `${sName} (${CURRENT_CANDIDATE_ID})` : CURRENT_CANDIDATE_ID;
                const batchPart = result.student.batch ? ` • ${result.student.batch}` : '';
                greetingEl.innerHTML = `Signed in as <strong class="text-blue-300">${escapeHtml(namePart)}</strong>${escapeHtml(batchPart)}`;
            }

            if (source === 'modal') {
                const modal = document.getElementById('modal-candidate-id');
                if (modal) modal.classList.add('hidden');
            }

            updateCandidateIdDisplay();
            await renderPaperGrid();
            checkPreviousSession();
            return true;
        } finally {
            if (btn && !silent) {
                btn.disabled = false;
                if (btn.dataset.origText) btn.innerHTML = btn.dataset.origText;
            }
        }
    }

    function logoutCandidate() {
        const gateInp = document.getElementById('gate-input-candidate-id');
        if (gateInp) gateInp.value = '';
        showVerificationGate();
    }

    function escapeHtml(str) {
        return String(str || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    function getResolvedStudentName() {
        const p = CURRENT_STUDENT_PROFILE;
        const raw = p ? (p.name || p.candidateName || p.CandidateName || p.studentName || p.StudentName || p.fullName || '') : '';
        const trimmed = String(raw || '').trim();
        if (!trimmed || trimmed.toUpperCase() === String(CURRENT_CANDIDATE_ID || '').trim().toUpperCase()) {
            return '';
        }
        return trimmed;
    }

    function updateCandidateIdDisplay() {
        const sName = getResolvedStudentName();
        const el = document.getElementById('display-candidate-id');
        if (el) {
            el.innerText = sName ? `${sName} (${CURRENT_CANDIDATE_ID})` : (CURRENT_CANDIDATE_ID || '—');
        }

        const examIdEl = document.getElementById('exam-candidate-id-display');
        if (examIdEl) examIdEl.innerText = `Roll No: ${CURRENT_CANDIDATE_ID || '—'}`;

        const examNameEl = document.getElementById('exam-candidate-name');
        const displayName = sName || 'Student';
        if (examNameEl) examNameEl.innerText = displayName;

        const avatarEl = document.getElementById('exam-candidate-avatar');
        if (avatarEl) avatarEl.innerText = (displayName.charAt(0) || 'S').toUpperCase();
    }

    function openCandidateIdModal() {
        const inp = document.getElementById('input-candidate-id');
        const err = document.getElementById('modal-candidate-error');
        if (inp) inp.value = CURRENT_CANDIDATE_ID;
        if (err) err.classList.add('hidden');
        document.getElementById('modal-candidate-id').classList.remove('hidden');
    }

    // 9. PAPER GRID RENDERING (Firebase-Only)
    function getPaperOrder() {
        const order = [];
        (FIREBASE_PAPERS || []).forEach(p => {
            const pid = Number(p.id);
            if (pid && !order.includes(pid)) {
                order.push(pid);
            }
        });
        order.sort((a, b) => a - b);
        return order;
    }

    function getPaperMarkingSummary(paper) {
        const fallbackPos = (paper && typeof paper.marksCorrect === 'number') ? paper.marksCorrect : 4;
        const fallbackNeg = (paper && typeof paper.marksNegative === 'number') ? paper.marksNegative : -1;
        const posSet = new Set();
        const negSet = new Set();
        let totalQ = 0;
        let totalMaxScore = 0;
        let sumSec = 0;

        (paper?.sections || []).forEach(s => {
            (s.questions || []).forEach(q => {
                totalQ++;
                sumSec += (q.timeLimitSec || 120);
                const qPos = typeof q.marksCorrect === 'number' ? q.marksCorrect : fallbackPos;
                const qNeg = typeof q.marksNegative === 'number' ? q.marksNegative : fallbackNeg;
                posSet.add(qPos);
                negSet.add(qNeg);
                totalMaxScore += qPos;
            });
        });

        const posVals = [...posSet].sort((a, b) => a - b);
        const negVals = [...negSet].sort((a, b) => a - b);
        const posUniform = posVals.length === 1 ? posVals[0] : (posVals.length === 0 ? fallbackPos : null);
        const negUniform = negVals.length === 1 ? negVals[0] : (negVals.length === 0 ? fallbackNeg : null);

        const posLabel = posUniform !== null
            ? `+${posUniform}`
            : `+${posVals[0]} to +${posVals[posVals.length - 1]}`;
        const fmtNeg = (n) => n === 0 ? '0' : `${n > 0 ? '+' : '−'}${Math.abs(n)}`;
        const negLabel = negUniform !== null
            ? fmtNeg(negUniform)
            : `${fmtNeg(negVals[0])} to ${fmtNeg(negVals[negVals.length - 1])}`;

        return {
            totalQ,
            totalMaxScore,
            sumSec,
            posLabel,
            negLabel,
            posUniform,
            negUniform,
            posSub: posUniform !== null ? `per question (Total ${totalMaxScore} marks)` : `varies per question (Total ${totalMaxScore} marks)`,
            negSub: negUniform === 0 ? 'no negative marking' : (negUniform !== null ? 'per wrong answer' : 'varies per question'),
            cardMarkingLabel: `${posLabel} / ${negLabel} Marking`
        };
    }

    function hasAnswerValue(val) {
        return Array.isArray(val) ? val.length > 0 : (val !== null && val !== undefined && val !== '');
    }

    function normalizeMsqAnswerIndices(rawAnswer, options = []) {
        const str = Array.isArray(rawAnswer) ? rawAnswer.join(', ') : String(rawAnswer || '').trim();
        if (!str) return [];

        const cleanOpts = (options || []).map(o => String(o || '').trim());
        const exactWholeIdx = cleanOpts.findIndex(o => o && o === str);
        if (exactWholeIdx >= 0) return [exactWholeIdx];

        const tokens = str.split(/[,;|]+/).map(t => t.trim()).filter(Boolean);
        const indices = new Set();

        tokens.forEach(tok => {
            let idx = cleanOpts.findIndex(o => o && o === tok);
            if (idx < 0) {
                idx = cleanOpts.findIndex(o => o && o.toLowerCase() === tok.toLowerCase());
            }
            if (idx >= 0) {
                indices.add(idx);
                return;
            }
            if (/^[A-Za-z]$/.test(tok)) {
                const letterIdx = tok.toUpperCase().charCodeAt(0) - 65;
                if (letterIdx >= 0 && (cleanOpts.length === 0 || letterIdx < cleanOpts.length)) {
                    indices.add(letterIdx);
                }
                return;
            }
            if (/^\d+$/.test(tok)) {
                const n = parseInt(tok, 10);
                if (n >= 0 && (cleanOpts.length === 0 || n < cleanOpts.length)) {
                    indices.add(n);
                }
            }
        });

        return Array.from(indices).sort((a, b) => a - b);
    }

    async function getCandidatePaperHistoryMap(candidateId) {
        const cleanId = String(candidateId || '').trim().toUpperCase();
        const map = {};
        if (!cleanId) return map;

        if (typeof FirebaseService !== 'undefined' && typeof FirebaseService.getCandidateSubmissions === 'function') {
            const subs = await FirebaseService.getCandidateSubmissions(cleanId);
            subs.forEach(s => {
                const pidKey = String(s.paperId ?? '');
                if (pidKey && !map[pidKey]) {
                    map[pidKey] = {
                        score: s.score ?? 0,
                        maxScore: s.maxScore || 100,
                        timestamp: s.timestamp || ''
                    };
                }
            });
        }
        return map;
    }

    async function renderPaperGrid() {
        const grid = document.getElementById('paper-grid');
        if (!grid || !CURRENT_CANDIDATE_ID) return;

        try {
            await syncPapersFromFirebase();
        } catch(e) {
            console.error("Failed to load papers from Firebase:", e);
            grid.innerHTML = `
            <div class="col-span-full py-12 text-center text-red-300 bg-red-950/30 border border-red-800/60 rounded-2xl p-6">
                <i class="fas fa-exclamation-triangle text-2xl mb-2"></i>
                <h4 class="font-bold text-sm mb-1">Unable to load papers from Firebase</h4>
                <p class="text-xs text-red-300/80">Please check your internet connection and refresh.</p>
            </div>`;
            return;
        }

        const order = getPaperOrder();
        updateCandidateIdDisplay();

        // Look up per-student paper restrictions
        let studentAllowedPapers = null;
        try {
            const cleanId = String(CURRENT_CANDIDATE_ID || '').trim().toUpperCase();
            if (cleanId && typeof FirebaseService !== 'undefined') {
                const students = await FirebaseService.getStudents();
                const matchedStudent = students.find(s => String(s.candidateId).trim().toUpperCase() === cleanId);
                if (matchedStudent) {
                    CURRENT_STUDENT_PROFILE = matchedStudent;
                    const allowed = String(matchedStudent.allowedPapers || 'ALL').trim().toUpperCase();
                    if (allowed !== 'ALL') {
                        studentAllowedPapers = allowed.split(',').map(x => x.trim()).filter(Boolean);
                    }
                }
            }
        } catch(e) {}

        const cleanId = String(CURRENT_CANDIDATE_ID || '').trim().toUpperCase();
        const history = await getCandidatePaperHistoryMap(cleanId);

        // Filter out papers the student has no access to
        const accessibleOrder = order.filter(pid => {
            if (studentAllowedPapers && !studentAllowedPapers.includes(String(pid))) {
                return false;
            }

            const paperData = generatePaperByID(pid);
            if (!paperData) return false;

            if (paperData.accessMode === 'WHITELIST') {
                const allowed = (paperData.allowedCandidates || []).map(x => String(x).trim().toUpperCase());
                if (allowed.length > 0 && !allowed.includes(cleanId)) {
                    return false;
                }
                if (allowed.length === 0 && !CURRENT_STUDENT_PROFILE) {
                    return false;
                }
            }

            return true;
        });

        const papersCountEl = document.getElementById('meta-papers-count');
        if (papersCountEl) papersCountEl.innerText = accessibleOrder.length;

        if (accessibleOrder.length === 0) {
            grid.innerHTML = `
            <div class="col-span-full py-16 text-center text-slate-400 bg-slate-900/40 border border-slate-800/80 rounded-3xl p-8 backdrop-blur-md">
                <div class="w-14 h-14 rounded-2xl bg-slate-800/80 border border-slate-700/60 flex items-center justify-center mx-auto mb-3 text-slate-400 shadow-lg">
                    <i class="fas fa-lock text-xl text-amber-400"></i>
                </div>
                <h4 class="text-white font-bold text-base mb-1">No Tests Assigned</h4>
                <p class="text-xs text-slate-400 max-w-md mx-auto">There are currently no exams assigned to Roll Number <span class="text-blue-300 font-mono font-bold">${escapeHtml(cleanId)}</span>. Please contact your examination coordinator for access.</p>
            </div>`;
            return;
        }

        grid.innerHTML = accessibleOrder.map(pid => {
            const prev = history[pid] || history[String(pid)];
            const displayNum = pid;
            const paperData = generatePaperByID(pid);
            const accessMode = paperData.accessMode || "PUBLIC";

            const summary = getPaperMarkingSummary(paperData);
            const totalQ = summary.totalQ;
            const paperMaxMarks = summary.totalMaxScore;
            const sectionNames = (paperData.sections || []).filter(s => s.questions && s.questions.length > 0).map(s => s.name);

            const subjectPillsHtml = sectionNames.length > 0
                ? sectionNames.slice(0, 3).map(n => `<span class="subj-pill">${escapeHtml(n)}</span>`).join('') +
                  (sectionNames.length > 3 ? `<span class="subj-pill">+${sectionNames.length - 3} more</span>` : '')
                : '<span class="subj-pill">ECE General</span>';

            const marksLabel = summary.cardMarkingLabel;

            let accessBadge = '';
            if (accessMode === 'PIN_PROTECTED') {
                accessBadge = '<span class="badge-access-pin text-[10px] font-bold px-2 py-0.5 rounded-full"><i class="fas fa-key mr-1"></i>PIN</span>';
            } else if (accessMode === 'WHITELIST') {
                accessBadge = '<span class="badge-access-whitelist text-[10px] font-bold px-2 py-0.5 rounded-full"><i class="fas fa-user-lock mr-1"></i>Restricted</span>';
            }

            if (prev) {
                const maxDisplay = prev.maxScore || paperMaxMarks || 100;
                const pct = maxDisplay > 0 ? Math.max(0, Math.min(100, Math.round((prev.score / maxDisplay) * 100))) : 0;
                const retestAllowed = paperData.allowRetest !== false;
                const showResult = paperData.showResult !== false;
                const actionBtnHtml = retestAllowed
                    ? `<button class="btn-retake-test"><i class="fas fa-redo-alt mr-1.5"></i>Retake Test</button>`
                    : `<button type="button" disabled class="btn-retake-disabled"><i class="fas fa-lock mr-1.5"></i>Completed &bull; Retest Disabled</button>`;
                const scoreSummaryHtml = showResult
                    ? `
                        <div class="mb-4 bg-slate-950/65 rounded-xl p-3 border border-emerald-500/20">
                            <div class="flex items-center justify-between text-[10px] uppercase font-bold tracking-wider mb-1">
                                <span class="text-slate-400">Score Achieved</span>
                                <span class="text-emerald-300 font-mono">${pct}%</span>
                            </div>
                            <div class="flex items-baseline space-x-1.5 mb-2">
                                <span class="text-2xl font-black ${prev.score >= 0 ? 'text-emerald-400' : 'text-red-400'}">${prev.score}</span>
                                <span class="text-xs text-slate-500 font-medium">/ ${maxDisplay}</span>
                            </div>
                            <div class="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
                                <div class="h-full bg-gradient-to-r from-emerald-500 to-teal-400 rounded-full" style="width:${pct}%"></div>
                            </div>
                        </div>`
                    : `
                        <div class="mb-4 bg-slate-950/65 rounded-xl p-3 border border-slate-700/60 flex items-center gap-2.5 text-xs text-slate-300">
                            <i class="fas fa-eye-slash text-amber-400"></i>
                            <span>Submitted &bull; Results withheld by administrator</span>
                        </div>`;
                return `
                <div class="paper-card paper-card-completed p-5 relative group shadow-lg flex flex-col justify-between" ${retestAllowed ? `data-pid="${pid}"` : `data-retest-locked="${pid}"`}>
                    <div>
                        <div class="flex items-center justify-between mb-3">
                            <span class="tag-completed"><i class="fas fa-check-circle mr-1"></i>COMPLETED</span>
                            <div class="flex items-center gap-1.5">
                                ${accessBadge}
                                <span class="text-[10px] text-emerald-300/90 font-mono bg-emerald-950/60 px-2 py-0.5 rounded-md border border-emerald-500/20">Paper ${displayNum}</span>
                            </div>
                        </div>
                        <h3 class="text-white text-base font-extrabold leading-snug mb-2">${escapeHtml(paperData.title || ('Brisance Exam ' + displayNum))}</h3>
                        <div class="flex flex-wrap gap-1.5 mb-3">${subjectPillsHtml}</div>
                        ${scoreSummaryHtml}
                    </div>
                    ${actionBtnHtml}
                </div>`;
            } else {
                return `
                <div class="paper-card paper-card-unlocked p-5 relative group cursor-pointer flex flex-col justify-between" data-pid="${pid}">
                    <div>
                        <div class="flex items-center justify-between mb-3">
                            <span class="tag-unlocked"><i class="fas fa-unlock-alt mr-1"></i>AVAILABLE</span>
                            <div class="flex items-center gap-1.5">
                                ${accessBadge}
                                <span class="text-[10px] text-sky-300/90 font-mono bg-sky-950/60 px-2 py-0.5 rounded-md border border-sky-500/25">Paper ${displayNum}</span>
                            </div>
                        </div>
                        <h3 class="text-white text-base font-extrabold leading-snug mb-2 group-hover:text-sky-200 transition-colors">${escapeHtml(paperData.title || ('Brisance Exam ' + displayNum))}</h3>
                        <div class="flex flex-wrap items-center gap-2 text-[11px] text-slate-300/80 mb-3 font-medium">
                            <span class="inline-flex items-center gap-1"><i class="fas fa-list-ol text-cyan-400/85 text-[10px]"></i>${totalQ} Qs</span>
                            <span>&bull;</span>
                            <span class="inline-flex items-center gap-1"><i class="far fa-clock text-indigo-400/80 text-[10px]"></i>${paperData.durationMinutes || 90}m</span>
                            <span>&bull;</span>
                            <span>${marksLabel}</span>
                        </div>
                        <div class="flex flex-wrap gap-1.5 mb-4">${subjectPillsHtml}</div>
                    </div>
                    <button class="btn-start-test"><i class="fas fa-play mr-1.5 text-xs"></i>Start Exam</button>
                </div>`;
            }
        }).join('');

        grid.querySelectorAll('[data-pid]').forEach(el => {
            el.onclick = (e) => {
                let pid = el.getAttribute('data-pid');
                if (!pid) pid = e.target.closest('[data-pid]')?.getAttribute('data-pid');
                if (pid) verifyAndPreparePaper(parseInt(pid, 10));
            };
        });
    }

    async function verifyAndPreparePaper(id) {
        if (!CURRENT_CANDIDATE_ID) {
            showVerificationGate("Please verify your Student Roll Number first.");
            return;
        }
        try {
            let paper = null;
            if (typeof FirebaseService !== 'undefined' && typeof FirebaseService.getPaperById === 'function') {
                paper = await FirebaseService.getPaperById(id);
                if (paper) {
                    const idx = FIREBASE_PAPERS.findIndex(p => String(p.id) === String(id));
                    if (idx >= 0) FIREBASE_PAPERS[idx] = paper;
                    else FIREBASE_PAPERS.push(paper);
                }
            } else {
                paper = generatePaperByID(id);
            }
            if (!paper) {
                alert("This exam paper could not be found in Firebase.");
                return;
            }

            const qCount = (paper.sections || []).reduce((acc, s) => acc + (s.questions ? s.questions.length : 0), 0);
            if (qCount === 0) {
                alert("This exam paper has no questions yet. Please contact your instructor.");
                return;
            }

            if (paper.allowRetest === false) {
                const historyMap = await getCandidatePaperHistoryMap(CURRENT_CANDIDATE_ID);
                if (historyMap[String(id)]) {
                    alert("You have already completed this exam. Retest is disabled by the administrator.");
                    return;
                }
            }

            if (typeof FirebaseService !== 'undefined') {
                const cleanId = String(CURRENT_CANDIDATE_ID || '').trim().toUpperCase();
                const students = await FirebaseService.getStudents();
                if (students.length > 0) {
                    const matchedStudent = students.find(s => String(s.candidateId).trim().toUpperCase() === cleanId);
                    if (!matchedStudent) {
                        showVerificationGate("Your Roll Number is no longer in the authorized student list.");
                        return;
                    }
                    const allowed = String(matchedStudent.allowedPapers || 'ALL').trim().toUpperCase();
                    if (allowed !== 'ALL') {
                        const allowedIds = allowed.split(',').map(x => x.trim()).filter(Boolean);
                        if (!allowedIds.includes(String(id))) {
                            alert(`You are not authorized to access Paper ${id}.\nYour allowed papers are: ${allowedIds.join(', ')}`);
                            return;
                        }
                    }
                }

                const authCheck = await FirebaseService.isCandidateAuthorizedForPaper(CURRENT_CANDIDATE_ID, paper);
                if (authCheck && authCheck.requiresPin) {
                    const tid = document.getElementById('access-target-paper-id');
                    if (tid) tid.value = id;
                    const pinInp = document.getElementById('input-paper-access-pin');
                    if (pinInp) pinInp.value = '';
                    const msg = document.getElementById('paper-access-msg');
                    if (msg) msg.innerText = `"${paper.title || ('Paper ' + id)}" is passcode protected. Please enter access PIN:`;
                    const modal = document.getElementById('modal-paper-access');
                    if (modal) modal.classList.remove('hidden');
                    return;
                }

                if (authCheck && !authCheck.authorized) {
                    alert(authCheck.reason || 'You are not authorized to attempt this exam.');
                    return;
                }
            }
            preparePaper(id);
        } catch(e) {
            console.warn('verifyAndPreparePaper error:', e);
            alert('Unable to verify paper access. Please try again.');
        }
    }

    function handlePaperAccessSubmit(e) {
        e.preventDefault();
        const paperId = parseInt(document.getElementById('access-target-paper-id').value, 10);
        const enteredPin = document.getElementById('input-paper-access-pin').value.trim();
        const paper = generatePaperByID(paperId);

        if (paper && paper.accessPin && paper.accessPin !== enteredPin) {
            alert("Invalid Exam Passcode! Please check and try again.");
            return;
        }

        document.getElementById('modal-paper-access').classList.add('hidden');
        preparePaper(paperId);
    }

    function preparePaper(id) {
        STATE.tempPaper = generatePaperByID(id);
        if (!STATE.tempPaper) return;

        const summary = getPaperMarkingSummary(STATE.tempPaper);
        const totalQ = summary.totalQ;
        const sumSec = summary.sumSec;

        const calcDurationMins = STATE.tempPaper.durationMinutes || Math.max(10, Math.ceil(sumSec / 60));
        STATE.tempPaper.durationMinutes = calcDurationMins;

        document.getElementById('inst-paper-name').innerText = STATE.tempPaper.title;
        document.getElementById('inst-total-q').innerText = totalQ;
        document.getElementById('inst-q-breakdown').innerText = (STATE.tempPaper.sections || []).filter(s => s.questions.length > 0).map(s => `${s.questions.length} ${s.name}`).join(', ') || '—';

        const hrs = Math.floor(calcDurationMins / 60);
        const mins = calcDurationMins % 60;
        document.getElementById('inst-duration-display').innerText = hrs > 0 ? `${hrs}h ${mins ? mins + 'm' : ''}` : `${mins}m`;
        document.getElementById('inst-duration-sub').innerText = `${calcDurationMins} minutes total`;

        const instCorrect = document.getElementById('inst-marks-correct');
        if (instCorrect) instCorrect.innerText = summary.posLabel;
        const instCorrectSub = document.getElementById('inst-marks-correct-sub');
        if (instCorrectSub) instCorrectSub.innerText = summary.posSub;
        const instNegative = document.getElementById('inst-marks-negative');
        if (instNegative) instNegative.innerText = summary.negLabel;
        const instNegativeSub = document.getElementById('inst-marks-negative-sub');
        if (instNegativeSub) instNegativeSub.innerText = summary.negSub;

        const lockMins = Math.max(0, parseInt(STATE.tempPaper.submitLockMinutes, 10) || 0);
        const lockNote = document.getElementById('inst-submit-lock-note');
        const lockMinsEl = document.getElementById('inst-submit-lock-mins');
        if (lockNote) lockNote.classList.toggle('hidden', lockMins <= 0);
        if (lockMinsEl) lockMinsEl.innerText = lockMins;

        document.getElementById('screen-setup').classList.add('hidden');
        document.getElementById('screen-instructions').classList.remove('hidden');
    }

    function confirmInstructions() { startExam(STATE.tempPaper); }

    function checkPreviousSession() {
        const alertEl = document.getElementById('resume-alert');
        if (!alertEl) return;
        const raw = sessionStorage.getItem(SESSION_KEY);
        if (raw && CURRENT_CANDIDATE_ID) {
            alertEl.classList.remove('hidden');
        } else {
            alertEl.classList.add('hidden');
        }
    }

    async function resumeExamSession() {
        if (!CURRENT_CANDIDATE_ID) {
            showVerificationGate("Please verify your Roll Number to resume.");
            return;
        }
        const savedRaw = sessionStorage.getItem(SESSION_KEY);
        if (!savedRaw) return;
        const saved = Security.decryptStorage(savedRaw);
        if (!saved) { alert("Session corrupted"); sessionStorage.removeItem(SESSION_KEY); return; }

        if (saved.paper && saved.paper.id) {
            let latestPaper = saved.paper;
            try {
                if (typeof FirebaseService !== 'undefined' && typeof FirebaseService.getPaperById === 'function') {
                    const fbPaper = await FirebaseService.getPaperById(saved.paper.id);
                    if (fbPaper) {
                        latestPaper = fbPaper;
                        saved.paper.submitLockMinutes = fbPaper.submitLockMinutes;
                    }
                }
            } catch(e) {}
            if (latestPaper.allowRetest === false) {
                const historyMap = await getCandidatePaperHistoryMap(CURRENT_CANDIDATE_ID);
                if (historyMap[String(latestPaper.id)]) {
                    sessionStorage.removeItem(SESSION_KEY);
                    checkPreviousSession();
                    alert("You have already submitted this exam and retest is disabled by the administrator.");
                    return;
                }
            }
        }

        Object.assign(STATE, saved);

        if (STATE.paper && STATE.paper.sections) {
            STATE.flatQuestions = [];
            STATE.paper.sections.forEach((sec, sIdx) => {
                (sec.questions || []).forEach((q, qIdx) => {
                    STATE.flatQuestions.push({ ...q, sectionIndex: sIdx, localIndex: qIdx, sectionName: sec.name });
                });
            });
        }

        updateCandidateIdDisplay();
        syncStudentProfileFromFirebase();
        document.getElementById('screen-setup').classList.add('hidden');
        document.getElementById('screen-instructions').classList.add('hidden');
        document.getElementById('screen-exam').classList.remove('hidden');
        document.getElementById('screen-exam').classList.add('flex');
        document.getElementById('exam-name-display').innerText = STATE.paper.title;
        generateWatermark();
        enableProctoring();
        checkOrientation();
        renderSubjectTabs();
        startTimer();
        updateSubmitLockUI();
        loadQuestion(saved.questionGlobalIndex || 0);
    }

    function startExam(paper) {
        if (!paper) return;
        IS_FINISHING_EXAM = false;
        STATE.paper = paper;
        STATE.timeRemaining = (paper.durationMinutes || 90) * 60;
        STATE.warnings = 0;
        STATE.answers = {};
        STATE.flatQuestions = [];
        STATE.fontSize = 1;

        (paper.sections || []).forEach((sec, sIdx) => {
            const questions = [...(sec.questions || [])];
            for (let i = questions.length - 1; i > 0; i--) {
                const j = Math.floor(Math.random() * (i + 1));
                [questions[i], questions[j]] = [questions[j], questions[i]];
            }
            sec.questions = questions;
            questions.forEach((q, qIdx) => {
                STATE.flatQuestions.push({ ...q, sectionIndex: sIdx, localIndex: qIdx, sectionName: sec.name });
                STATE.answers[q.id] = { value: null, status: 'not-visited', timeSpentSec: 0 };
            });
        });

        updateCandidateIdDisplay();
        syncStudentProfileFromFirebase();
        document.getElementById('screen-instructions').classList.add('hidden');
        document.getElementById('screen-exam').classList.remove('hidden');
        document.getElementById('screen-exam').classList.add('flex');
        document.getElementById('exam-name-display').innerText = paper.title;

        generateWatermark();
        enableProctoring();
        checkOrientation();
        renderSubjectTabs();
        startTimer();
        updateSubmitLockUI();
        loadQuestion(0);
        saveSession();
    }

    function loadQuestion(index) {
        if (index < 0 || index >= STATE.flatQuestions.length) return;
        STATE.questionGlobalIndex = index;
        const q = STATE.flatQuestions[index];
        STATE.sectionIndex = q.sectionIndex;

        renderSubjectTabs();

        const ans = STATE.answers[q.id];
        if (ans.status === 'not-visited') ans.status = 'not-answered';

        document.getElementById('q-num').innerText = q.localIndex + 1;
        const typeBadge = document.getElementById('q-type-badge');
        if (typeBadge) {
            if (q.type === 'MSQ') {
                typeBadge.innerText = 'MSQ (Multi-Select)';
                typeBadge.className = 'text-[10px] md:text-xs font-bold px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-700 uppercase tracking-wide';
            } else if (q.type === 'NUMERICAL') {
                typeBadge.innerText = 'NUMERICAL';
                typeBadge.className = 'text-[10px] md:text-xs font-bold px-2 py-0.5 rounded-full bg-pink-100 text-pink-700 uppercase tracking-wide';
            } else {
                typeBadge.innerText = 'MCQ';
                typeBadge.className = 'text-[10px] md:text-xs font-bold px-2 py-0.5 rounded-full bg-blue-100 text-blue-700 uppercase tracking-wide';
            }
        }

        const secBadge = document.getElementById('section-badge');
        if (secBadge) {
            secBadge.innerText = q.section || (q.type === 'NUMERICAL' ? 'Section B' : 'Section A');
            secBadge.className = (q.section === 'Section B' || q.type === 'NUMERICAL') ? 'section-b-badge self-start' : 'section-a-badge self-start';
        }

        // Per-Question Live Pacing Timer
        if (QUESTION_PACE_INTERVAL) clearInterval(QUESTION_PACE_INTERVAL);
        QUESTION_TIME_SPENT = ans.timeSpentSec || 0;
        const targetSec = q.timeLimitSec || 120;

        const targetMinStr = Math.floor(targetSec / 60) + ':' + String(targetSec % 60).padStart(2, '0');
        const targetEl = document.getElementById('q-target-time');
        if (targetEl) targetEl.innerText = `/ ${targetMinStr}`;

        const updatePaceDisplay = () => {
            const m = Math.floor(QUESTION_TIME_SPENT / 60);
            const s = QUESTION_TIME_SPENT % 60;
            const timeEl = document.getElementById('q-pace-time');
            if (timeEl) timeEl.innerText = `${m}:${String(s).padStart(2, '0')}`;

            const widget = document.getElementById('q-pace-widget');
            if (widget) {
                widget.className = QUESTION_TIME_SPENT > targetSec
                    ? "hidden sm:inline-flex pace-timer-widget pace-timer-exceeded"
                    : "hidden sm:inline-flex pace-timer-widget pace-timer-normal";
            }
        };
        updatePaceDisplay();

        QUESTION_PACE_INTERVAL = setInterval(() => {
            QUESTION_TIME_SPENT++;
            ans.timeSpentSec = QUESTION_TIME_SPENT;
            updatePaceDisplay();
        }, 1000);

        // Per-Question Marks Badge & Header Marks
        const qMarksBadge = document.getElementById('q-marks-badge');
        const qPos = typeof q.marksCorrect === 'number' ? q.marksCorrect : (STATE.paper && typeof STATE.paper.marksCorrect === 'number' ? STATE.paper.marksCorrect : 4);
        const qNeg = typeof q.marksNegative === 'number' ? q.marksNegative : (STATE.paper && typeof STATE.paper.marksNegative === 'number' ? STATE.paper.marksNegative : -1);

        const hdrPos = document.getElementById('q-header-pos');
        const hdrNeg = document.getElementById('q-header-neg');
        if (hdrPos) hdrPos.innerText = qPos;
        if (hdrNeg) hdrNeg.innerText = Math.abs(qNeg);

        if (qMarksBadge) {
            document.getElementById('q-marks-correct-val').innerText = qPos;
            document.getElementById('q-marks-negative-val').innerText = Math.abs(qNeg);
            qMarksBadge.classList.remove('hidden');
        }

        const contentDiv = document.getElementById('question-text');
        const normalizeHtmlImages = (html) => (typeof ImageUtils !== 'undefined' ? ImageUtils.normalizeHtmlImageUrls(html) : html);
        contentDiv.innerHTML = normalizeHtmlImages(q.content);
        contentDiv.style.fontSize = `${STATE.fontSize}rem`;

        // Question Image Display (with Google Drive URL conversion & fallback)
        const qImageWrap = document.getElementById('q-image-wrap');
        const qImage = document.getElementById('q-image');
        const qImageHint = document.getElementById('q-image-hint');
        const qImageError = document.getElementById('q-image-error');
        const rawImgUrl = (q.imageUrl || q.image || '').trim();
        if (rawImgUrl && qImageWrap && qImage) {
            if (qImageError) {
                qImageError.classList.add('hidden');
                qImageError.textContent = '';
            }
            if (qImageHint) qImageHint.classList.remove('hidden');
            qImage.classList.remove('hidden');
            qImageWrap.classList.remove('hidden');

            const onImageFail = (_, isDrive) => {
                qImage.classList.add('hidden');
                if (qImageHint) qImageHint.classList.add('hidden');
                if (qImageError) {
                    qImageError.innerHTML = isDrive
                        ? '<i class="fas fa-exclamation-triangle mr-1"></i>Image could not be loaded from Google Drive. Ask the exam admin to set Drive sharing to <strong>"Anyone with the link"</strong>.'
                        : '<i class="fas fa-exclamation-triangle mr-1"></i>Question image could not be loaded.';
                    qImageError.classList.remove('hidden');
                }
            };

            if (typeof ImageUtils !== 'undefined') {
                ImageUtils.loadImageWithFallback(qImage, rawImgUrl, { onAllFailed: onImageFail });
            } else {
                qImage.referrerPolicy = 'no-referrer';
                qImage.onerror = () => onImageFail(rawImgUrl, false);
                qImage.src = rawImgUrl;
            }
        } else if (qImageWrap) {
            qImageWrap.classList.add('hidden');
            if (qImageError) qImageError.classList.add('hidden');
            if (qImage) {
                if (typeof ImageUtils !== 'undefined') ImageUtils.cancelImageLoad(qImage);
                else qImage.removeAttribute('src');
            }
        }

        const optsDiv = document.getElementById('options-area');
        optsDiv.innerHTML = '';
        optsDiv.style.fontSize = `${STATE.fontSize}rem`;

        if (q.type === 'MCQ') {
            const letters = ['A', 'B', 'C', 'D'];
            (q.options || []).forEach((opt, i) => {
                const isSel = ans.value === i;
                const optEl = document.createElement('div');
                optEl.className = `option-card ${isSel ? 'selected' : ''}`;
                optEl.innerHTML = `
                    <div class="option-letter">${letters[i] || (i + 1)}</div>
                    <div class="text-gray-800 font-medium text-sm md:text-base leading-relaxed flex-1">${normalizeHtmlImages(opt)}</div>
                `;
                optEl.onclick = () => selectOption(i);
                optsDiv.appendChild(optEl);
            });
        } else if (q.type === 'MSQ') {
            const letters = ['A', 'B', 'C', 'D'];
            const selectedArr = Array.isArray(ans.value) ? ans.value.map(Number) : [];
            const hint = document.createElement('div');
            hint.className = 'text-xs font-semibold text-indigo-700 bg-indigo-50 border border-indigo-200 rounded-xl px-3 py-2 mb-2 flex items-center gap-2';
            hint.innerHTML = '<i class="fas fa-check-square text-indigo-500"></i> Multiple-Select Question: Select all correct options.';
            optsDiv.appendChild(hint);

            (q.options || []).forEach((opt, i) => {
                const isSel = selectedArr.includes(i);
                const optEl = document.createElement('div');
                optEl.className = `option-card ${isSel ? 'selected' : ''}`;
                optEl.innerHTML = `
                    <div class="option-checkbox">${isSel ? '<i class="fas fa-check text-[11px]"></i>' : ''}</div>
                    <div class="option-letter">${letters[i] || (i + 1)}</div>
                    <div class="text-gray-800 font-medium text-sm md:text-base leading-relaxed flex-1">${normalizeHtmlImages(opt)}</div>
                `;
                optEl.onclick = () => toggleMsqOption(i);
                optsDiv.appendChild(optEl);
            });
        } else {
            const wrap = document.createElement('div');
            wrap.className = 'flex flex-col max-w-md bg-gray-50 border border-gray-200 rounded-xl p-4';
            wrap.innerHTML = `<label class="text-xs font-bold text-gray-500 uppercase tracking-wide mb-2">Numerical Value Answer:</label>`;
            const input = document.createElement('input');
            input.type = 'text';
            input.className = 'p-3 bg-white border border-gray-300 rounded-lg focus:border-blue-500 focus:ring-2 focus:ring-blue-100 outline-none w-full font-mono text-xl text-gray-900 font-bold transition-all';
            input.placeholder = 'e.g. 25 or 3.14';
            input.value = ans.value || '';
            input.oninput = (e) => inputNumerical(e.target.value);
            wrap.appendChild(input);
            optsDiv.appendChild(wrap);
        }

        renderPalette();
        setupImageLightbox();

        if (typeof renderMathInElement !== 'undefined') {
            renderMathInElement(document.getElementById('question-area'), {
                delimiters: [
                    { left: "$$", right: "$$", display: true },
                    { left: "$", right: "$", display: false },
                    { left: "\\(", right: "\\)", display: false },
                    { left: "\\[", right: "\\]", display: true }
                ],
                throwOnError: false
            });
        }

        document.getElementById('btn-prev').disabled = index === 0;
        const isLastQ = index === STATE.flatQuestions.length - 1;
        document.getElementById('btn-next').innerText = isLastQ
            ? (getSubmitLockRemainingSec() > 0 ? 'Save Answer' : 'Save & Submit')
            : 'Save & Next';
        saveSession();
    }

    function selectOption(idx) {
        STATE.answers[STATE.flatQuestions[STATE.questionGlobalIndex].id].value = idx;
        loadQuestion(STATE.questionGlobalIndex);
    }
    function toggleMsqOption(idx) {
        const ans = STATE.answers[STATE.flatQuestions[STATE.questionGlobalIndex].id];
        const current = Array.isArray(ans.value) ? ans.value.map(Number) : [];
        const pos = current.indexOf(idx);
        if (pos >= 0) current.splice(pos, 1);
        else current.push(idx);
        current.sort((a, b) => a - b);
        ans.value = current.length > 0 ? current : null;
        if (current.length === 0) {
            if (ans.status === 'answered') ans.status = 'not-answered';
            else if (ans.status === 'marked-answered') ans.status = 'marked';
        }
        loadQuestion(STATE.questionGlobalIndex);
    }
    function inputNumerical(val) {
        STATE.answers[STATE.flatQuestions[STATE.questionGlobalIndex].id].value = val;
    }

    function saveAndNext() {
        const ans = STATE.answers[STATE.flatQuestions[STATE.questionGlobalIndex].id];
        if (hasAnswerValue(ans.value)) ans.status = (ans.status.includes('marked')) ? 'marked-answered' : 'answered';
        else if (!ans.status.includes('marked')) ans.status = 'not-answered';

        if (STATE.questionGlobalIndex < STATE.flatQuestions.length - 1) {
            loadQuestion(STATE.questionGlobalIndex + 1);
        } else if (getSubmitLockRemainingSec() > 0) {
            loadQuestion(STATE.questionGlobalIndex);
        } else {
            document.getElementById('modal-submit').classList.remove('hidden');
        }
    }

    function prevQuestion() { loadQuestion(STATE.questionGlobalIndex - 1); }

    function markForReview() {
        const ans = STATE.answers[STATE.flatQuestions[STATE.questionGlobalIndex].id];
        ans.status = hasAnswerValue(ans.value) ? 'marked-answered' : 'marked';
        if (STATE.questionGlobalIndex < STATE.flatQuestions.length - 1) loadQuestion(STATE.questionGlobalIndex + 1);
        else loadQuestion(STATE.questionGlobalIndex);
    }

    function clearResponse() {
        const ans = STATE.answers[STATE.flatQuestions[STATE.questionGlobalIndex].id];
        ans.value = null; ans.status = 'not-answered';
        loadQuestion(STATE.questionGlobalIndex);
    }

    function resizeFont(d) {
        STATE.fontSize = Math.min(1.5, Math.max(0.8, STATE.fontSize + d * 0.1));
        loadQuestion(STATE.questionGlobalIndex);
    }

    function renderPalette() {
        const questions = STATE.flatQuestions.filter(q => q.sectionIndex === STATE.sectionIndex);
        if (questions.length === 0) return;

        document.getElementById('palette-section-title').innerText = questions[0].sectionName || questions[0].section;

        const answeredSec = questions.filter(q => {
            const a = STATE.answers[q.id];
            return a && (a.status === 'answered' || a.status === 'marked-answered');
        }).length;

        const statsEl = document.getElementById('palette-stats');
        if (statsEl) statsEl.innerText = `${answeredSec}/${questions.length} Attempted`;

        document.getElementById('question-grid').innerHTML = questions.map(q => {
            const ans = STATE.answers[q.id];
            let cls = "status-btn ";
            if (STATE.questionGlobalIndex === STATE.flatQuestions.indexOf(q)) cls += "st-current ";
            if (ans.status === 'answered') cls += "st-answered";
            else if (ans.status === 'not-answered') cls += "st-not-answered";
            else if (ans.status === 'marked') cls += "st-marked";
            else if (ans.status === 'marked-answered') cls += "st-marked-answered";
            else cls += "st-not-visited";

            return `<div data-idx="${STATE.flatQuestions.indexOf(q)}" class="${cls}">${q.localIndex + 1}</div>`;
        }).join('');

        document.querySelectorAll('#question-grid div').forEach(el => {
            el.onclick = () => loadQuestion(parseInt(el.getAttribute('data-idx'), 10));
        });
    }

    function renderSubjectTabs() {
        const tabsContainer = document.getElementById('subject-tabs');
        if (!tabsContainer || !STATE.paper) return;

        tabsContainer.innerHTML = (STATE.paper.sections || []).map((sec, idx) => {
            const totalInSec = (sec.questions || []).length;
            const answeredInSec = (sec.questions || []).filter(q => {
                const a = STATE.answers[q.id];
                return a && (a.status === 'answered' || a.status === 'marked-answered');
            }).length;

            const isActive = idx === STATE.sectionIndex;
            return `
            <button data-sec="${idx}" class="whitespace-nowrap px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all duration-150 flex items-center gap-2 ${isActive ? 'tab-active' : 'bg-white text-gray-700 hover:bg-gray-100 border border-gray-200'}">
                <span>${escapeHtml(sec.name)}</span>
                <span class="text-[10px] px-1.5 py-0.5 rounded-full ${isActive ? 'bg-white/20 text-white' : 'bg-gray-100 text-gray-600 font-mono'}">${answeredInSec}/${totalInSec}</span>
            </button>`;
        }).join('');

        tabsContainer.querySelectorAll('button').forEach(el => {
            el.onclick = () => switchSection(parseInt(el.getAttribute('data-sec'), 10));
        });
    }

    function switchSection(secIdx) {
        const idx = STATE.flatQuestions.findIndex(q => q.sectionIndex === secIdx);
        if (idx !== -1) loadQuestion(idx);
    }

    function getSubmitLockMinutes() {
        return Math.max(0, parseInt(STATE.paper?.submitLockMinutes, 10) || 0);
    }

    function getSubmitLockRemainingSec() {
        const lockMins = getSubmitLockMinutes();
        if (!lockMins || !STATE.paper) return 0;
        if (STATE.timeRemaining <= 0) return 0;
        const totalSec = (STATE.paper.durationMinutes || 90) * 60;
        const elapsedSec = Math.max(0, totalSec - STATE.timeRemaining);
        return Math.max(0, lockMins * 60 - elapsedSec);
    }

    function formatLockCountdown(totalSec) {
        const s = Math.max(0, Math.ceil(totalSec));
        const hrs = Math.floor(s / 3600);
        const mins = Math.floor((s % 3600) / 60);
        const secs = s % 60;
        if (hrs > 0) {
            return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
        }
        return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    }

    function updateSubmitLockUI() {
        const btn = document.getElementById('btn-submit-main');
        const notice = document.getElementById('submit-lock-notice');
        const remaining = getSubmitLockRemainingSec();
        const lockMins = getSubmitLockMinutes();

        if (btn) {
            if (remaining > 0) {
                btn.disabled = true;
                btn.className = 'w-full py-2.5 bg-slate-200 text-slate-500 font-black rounded-xl border border-slate-300 cursor-not-allowed transition-all text-sm tracking-wide';
                btn.innerHTML = `<i class="fas fa-lock mr-2"></i>SUBMIT LOCKED (${formatLockCountdown(remaining)})`;
            } else {
                btn.disabled = false;
                btn.className = 'w-full py-2.5 bg-gradient-to-r from-emerald-600 to-emerald-700 hover:from-emerald-700 hover:to-emerald-800 text-white font-black rounded-xl shadow-lg shadow-emerald-500/25 transition-all text-sm tracking-wide';
                btn.innerHTML = '<i class="fas fa-paper-plane mr-2"></i>SUBMIT EXAM';
            }
        }
        if (notice) {
            if (remaining > 0) {
                notice.textContent = `Final submit disabled for first ${lockMins} min (${formatLockCountdown(remaining)} left)`;
                notice.classList.remove('hidden');
            } else {
                notice.classList.add('hidden');
                notice.textContent = '';
            }
        }
        const btnNext = document.getElementById('btn-next');
        if (btnNext && STATE.flatQuestions.length > 0 && STATE.questionGlobalIndex === STATE.flatQuestions.length - 1) {
            btnNext.innerText = remaining > 0 ? 'Save Answer' : 'Save & Submit';
        }
    }

    function requestManualSubmit() {
        if (getSubmitLockRemainingSec() > 0) {
            updateSubmitLockUI();
            return;
        }
        const modal = document.getElementById('modal-submit');
        if (modal) modal.classList.remove('hidden');
    }

    async function finishExam(options = {}) {
        if (IS_FINISHING_EXAM) return;
        if (!options.auto && getSubmitLockRemainingSec() > 0) {
            const modal = document.getElementById('modal-submit');
            if (modal) modal.classList.add('hidden');
            updateSubmitLockUI();
            return;
        }
        IS_FINISHING_EXAM = true;

        clearInterval(STATE.timerInterval);
        if (QUESTION_PACE_INTERVAL) clearInterval(QUESTION_PACE_INTERVAL);
        disableProctoring();
        sessionStorage.removeItem(SESSION_KEY);
        document.getElementById('screen-exam').classList.add('hidden');
        document.getElementById('modal-submit').classList.add('hidden');
        document.getElementById('screen-result').classList.remove('hidden');

        // Enforce paper retest & result visibility settings on results screen
        const retestAllowed = !(STATE.paper && STATE.paper.allowRetest === false);
        const showResultImmediate = !(STATE.paper && STATE.paper.showResult === false);

        const btnRetake = document.getElementById('btn-retake');
        const retakeNote = document.getElementById('retake-disabled-note');
        if (btnRetake) btnRetake.classList.toggle('hidden', !retestAllowed);
        if (retakeNote) retakeNote.classList.toggle('hidden', retestAllowed);

        const resHeading = document.getElementById('result-heading');
        if (resHeading) resHeading.innerText = showResultImmediate ? 'Exam Results' : 'Exam Submitted';
        const hiddenNoticeEl = document.getElementById('result-hidden-notice');
        const scoreCardsEl = document.getElementById('result-score-cards');
        const breakdownCardEl = document.getElementById('result-breakdown-card');
        if (hiddenNoticeEl) hiddenNoticeEl.classList.toggle('hidden', showResultImmediate);
        if (scoreCardsEl) scoreCardsEl.classList.toggle('hidden', !showResultImmediate);
        if (breakdownCardEl) breakdownCardEl.classList.toggle('hidden', !showResultImmediate);

        let score = 0, correct = 0, wrong = 0;
        let totalMaxScore = 0;
        const tbody = document.getElementById('result-table-body');
        tbody.innerHTML = '';

        const defaultPos = (STATE.paper && typeof STATE.paper.marksCorrect === 'number') ? STATE.paper.marksCorrect : CONFIG.marksCorrect;
        const defaultNeg = (STATE.paper && typeof STATE.paper.marksNegative === 'number') ? STATE.paper.marksNegative : CONFIG.marksWrong;

        STATE.flatQuestions.forEach((q, idx) => {
            const qMarksPos = typeof q.marksCorrect === 'number' ? q.marksCorrect : defaultPos;
            const qMarksNeg = typeof q.marksNegative === 'number' ? q.marksNegative : defaultNeg;
            totalMaxScore += qMarksPos;

            const ans = STATE.answers[q.id];
            let userDisp = '—';
            let resultStatus = 'Unattempted';
            let rowClass = 'result-row-neutral';

            const correctHash = q.answerHash;
            let isCorrect = false;

            if (ans && hasAnswerValue(ans.value)) {
                if (q.type === 'MCQ') {
                    const selectedText = q.options && q.options[ans.value] !== undefined ? q.options[ans.value] : String(ans.value);
                    userDisp = selectedText;

                    const userHashText = obfuscate(String(selectedText));
                    const userHashIndex = obfuscate(String(ans.value));
                    const userHashLetter = obfuscate(String.fromCharCode(65 + Number(ans.value)));
                    const plainAns = q.answer !== undefined ? String(q.answer).trim() : (correctHash ? deobfuscate(correctHash) : '');

                    if (
                        userHashText === correctHash ||
                        userHashIndex === correctHash ||
                        userHashLetter === correctHash ||
                        (plainAns && (
                            plainAns === String(selectedText).trim() ||
                            plainAns === String(ans.value).trim() ||
                            plainAns.toUpperCase() === String.fromCharCode(65 + Number(ans.value))
                        ))
                    ) {
                        isCorrect = true;
                    }
                } else if (q.type === 'MSQ') {
                    const selectedIndices = Array.isArray(ans.value)
                        ? [...new Set(ans.value.map(Number).filter(n => !isNaN(n)))].sort((a, b) => a - b)
                        : [];
                    userDisp = selectedIndices.map(i => {
                        const letter = String.fromCharCode(65 + i);
                        return (q.options && q.options[i] !== undefined) ? `${letter}: ${q.options[i]}` : letter;
                    }).join(', ');

                    const plainAns = q.answer !== undefined ? String(q.answer).trim() : (correctHash ? deobfuscate(correctHash).trim() : '');
                    const expectedIndices = normalizeMsqAnswerIndices(plainAns, q.options || []);
                    if (
                        expectedIndices.length > 0 &&
                        selectedIndices.length === expectedIndices.length &&
                        selectedIndices.every((v, i) => v === expectedIndices[i])
                    ) {
                        isCorrect = true;
                    }
                } else {
                    userDisp = String(ans.value).trim();
                    const plainAns = q.answer !== undefined ? String(q.answer).trim() : (correctHash ? deobfuscate(correctHash).trim() : '');
                    const userHash = obfuscate(userDisp);

                    if (
                        userHash === correctHash ||
                        (plainAns && (
                            userDisp.toLowerCase() === plainAns.toLowerCase() ||
                            (!isNaN(Number(userDisp)) && !isNaN(Number(plainAns)) && Math.abs(Number(userDisp) - Number(plainAns)) < 0.0001)
                        ))
                    ) {
                        isCorrect = true;
                    }
                }

                if (isCorrect) {
                    score += qMarksPos; correct++;
                    resultStatus = 'Correct';
                    rowClass = 'result-row-correct';
                } else {
                    score += qMarksNeg; wrong++;
                    resultStatus = 'Wrong';
                    rowClass = 'result-row-wrong';
                }
            }

            const trunc = (str) => String(str).length > 30 ? String(str).substring(0, 30) + '…' : str;

            const resultBadge = resultStatus === 'Correct'
                ? `<span class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-green-100 text-green-700 text-xs font-bold"><i class="fas fa-check text-[9px]"></i> Correct (+${qMarksPos})</span>`
                : resultStatus === 'Wrong'
                ? `<span class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-red-100 text-red-700 text-xs font-bold"><i class="fas fa-times text-[9px]"></i> Wrong (${qMarksNeg})</span>`
                : `<span class="px-2.5 py-0.5 rounded-full bg-gray-100 text-gray-500 text-xs font-semibold">Skipped (0)</span>`;

            if (showResultImmediate) {
                tbody.innerHTML += `
                    <tr class="border-b border-gray-100 hover:bg-gray-50 transition-colors ${rowClass}">
                        <td class="px-4 py-3 font-bold text-gray-700">${idx + 1}</td>
                        <td class="px-4 py-3 text-gray-500 text-xs font-semibold">${escapeHtml(q.sectionName || q.section || '—')}</td>
                        <td class="px-4 py-3 text-gray-700 max-w-[200px] truncate">${escapeHtml(trunc(userDisp))}</td>
                        <td class="px-4 py-3">${resultBadge}</td>
                    </tr>`;
            }
        });

        const resTitle = document.getElementById('result-paper-title');
        if (resTitle && STATE.paper) resTitle.innerText = STATE.paper.title;

        if (showResultImmediate) {
            document.getElementById('res-score').innerText = score;
            document.getElementById('res-correct').innerText = correct;
            document.getElementById('res-wrong').innerText = wrong;

            const maxScoreEl = document.getElementById('res-max-score');
            if (maxScoreEl) maxScoreEl.innerText = totalMaxScore || 100;

            const paperSummary = getPaperMarkingSummary(STATE.paper);
            const resCorrectSub = document.getElementById('res-correct-sub');
            if (resCorrectSub) resCorrectSub.innerText = paperSummary.posUniform !== null ? `${paperSummary.posLabel} marks each` : 'Per-question marks';
            const resWrongSub = document.getElementById('res-wrong-sub');
            if (resWrongSub) resWrongSub.innerText = paperSummary.negUniform === 0 ? 'No negative marking' : (paperSummary.negUniform !== null ? `${paperSummary.negLabel} mark each` : 'Per-question negative');

            const scoreBar = document.getElementById('score-bar');
            if (scoreBar) {
                const denom = totalMaxScore > 0 ? totalMaxScore : 100;
                const pct = Math.max(0, Math.min(100, Math.round((score / denom) * 100)));
                setTimeout(() => { scoreBar.style.width = pct + '%'; }, 100);
            }

            if (typeof renderMathInElement !== 'undefined') {
                renderMathInElement(tbody, {
                    delimiters: [
                        { left: "$$", right: "$$", display: true },
                        { left: "$", right: "$", display: false }
                    ],
                    throwOnError: false
                });
            }
        } else {
            document.getElementById('res-score').innerText = '—';
            document.getElementById('res-correct').innerText = '—';
            document.getElementById('res-wrong').innerText = '—';
        }

        try {
            if (typeof FirebaseService !== 'undefined') {
                PENDING_SUBMISSION_PROMISE = FirebaseService.saveSubmission({
                    candidateId: CURRENT_CANDIDATE_ID,
                    studentName: getResolvedStudentName() || CURRENT_CANDIDATE_ID,
                    paperId: STATE.paper ? STATE.paper.id : 'N/A',
                    paperTitle: STATE.paper ? STATE.paper.title : 'Brisance Exam',
                    score: score,
                    correct: correct,
                    wrong: wrong,
                    maxScore: totalMaxScore || 100,
                    totalQuestions: STATE.flatQuestions.length,
                    answers: STATE.answers,
                    timeTakenSeconds: STATE.paper ? ((STATE.paper.durationMinutes * 60) - STATE.timeRemaining) : 0
                });
                await PENDING_SUBMISSION_PROMISE;
            }
        } catch(e) {
            console.error("Could not save test submission to Firebase:", e);
            alert("Warning: Unable to save submission to Firebase. Please check your connection.");
        } finally {
            PENDING_SUBMISSION_PROMISE = null;
        }
    }

    async function retakeTest() {
        const pid = STATE.paper.id;
        try {
            if (typeof FirebaseService !== 'undefined' && typeof FirebaseService.getPaperById === 'function') {
                const livePaper = await FirebaseService.getPaperById(pid);
                if (livePaper) {
                    const idx = FIREBASE_PAPERS.findIndex(p => String(p.id) === String(pid));
                    if (idx >= 0) FIREBASE_PAPERS[idx] = livePaper;
                    else FIREBASE_PAPERS.push(livePaper);
                    STATE.paper = livePaper;
                }
            }
        } catch(e) {}

        if (STATE.paper && STATE.paper.allowRetest === false) {
            alert("Retest is disabled for this exam by the administrator.");
            return;
        }
        IS_FINISHING_EXAM = false;
        sessionStorage.removeItem(SESSION_KEY);
        document.getElementById('screen-result').classList.add('hidden');
        preparePaper(pid);
        confirmInstructions();
    }

    async function clearSessionAndHome() {
        sessionStorage.removeItem(SESSION_KEY);
        if (PENDING_SUBMISSION_PROMISE) {
            try { await PENDING_SUBMISSION_PROMISE; } catch(e) {}
        }
        location.reload();
    }

    function startTimer() {
        if (STATE.timerInterval) clearInterval(STATE.timerInterval);
        STATE.timerInterval = setInterval(() => {
            STATE.timeRemaining--;
            saveSession();
            updateSubmitLockUI();
            if (STATE.timeRemaining <= 0) finishExam({ auto: true });
            const h = Math.floor(Math.max(0, STATE.timeRemaining) / 3600);
            const m = Math.floor((Math.max(0, STATE.timeRemaining) % 3600) / 60);
            const s = Math.max(0, STATE.timeRemaining) % 60;
            const timerEl = document.getElementById('timer-display');
            if (timerEl) {
                timerEl.innerText = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
                timerEl.classList.toggle('timer-warning', STATE.timeRemaining <= 300);
            }
        }, 1000);
    }

    function saveSession() {
        const cleanState = {
            paper: STATE.paper,
            timeRemaining: STATE.timeRemaining,
            answers: STATE.answers,
            questionGlobalIndex: STATE.questionGlobalIndex,
            warnings: STATE.warnings
        };
        sessionStorage.setItem(SESSION_KEY, Security.encryptStorage(cleanState));
    }

    function enableProctoring() {
        const elem = document.documentElement;
        if (elem.requestFullscreen) elem.requestFullscreen().catch(() => {});
        document.addEventListener("visibilitychange", visibilityHandler);
        window.addEventListener("blur", triggerWarning);
    }

    function disableProctoring() {
        if (document.exitFullscreen && document.fullscreenElement) document.exitFullscreen().catch(() => {});
        document.removeEventListener("visibilitychange", visibilityHandler);
        window.removeEventListener("blur", triggerWarning);
    }

    function visibilityHandler() { if (document.hidden) triggerWarning(); }

    function triggerWarning() {
        if (document.getElementById('screen-exam').classList.contains('hidden') || !document.getElementById('modal-warning').classList.contains('hidden')) return;
        STATE.warnings++;
        document.getElementById('warning-count').innerText = STATE.warnings;
        saveSession();

        try {
            if (typeof FirebaseService !== 'undefined') {
                FirebaseService.logViolation({
                    candidateId: CURRENT_CANDIDATE_ID,
                    paperId: STATE.paper ? STATE.paper.id : 'N/A',
                    paperTitle: STATE.paper ? STATE.paper.title : 'Brisance Exam',
                    warningCount: STATE.warnings,
                    violationType: document.hidden ? 'Tab Switch / Browser Minimized' : 'Window Focus Lost / Desktop Interaction'
                });
            }
        } catch(e) {
            console.warn("Could not log violation:", e);
        }

        if (STATE.warnings > CONFIG.maxWarnings) {
            disableProctoring();
            alert("Maximum security violations reached. Exam auto-submitted.");
            finishExam({ auto: true });
        } else {
            document.getElementById('modal-warning').classList.remove('hidden');
        }
    }

    function resumeExam() {
        const elem = document.documentElement;
        if (elem.requestFullscreen) elem.requestFullscreen().catch(() => {});
        document.getElementById('modal-warning').classList.add('hidden');
    }

    function checkOrientation() {
        const overlay = document.getElementById('orientation-overlay');
        if (!overlay) return;
        if (document.getElementById('screen-exam').classList.contains('hidden')) {
            overlay.classList.add('hidden');
            return;
        }
        if (window.innerHeight > window.innerWidth) {
            overlay.classList.remove('hidden');
        } else {
            overlay.classList.add('hidden');
        }
    }

    function generateWatermark() {
        const examScreen = document.getElementById('screen-exam');
        if (!examScreen || examScreen.classList.contains('hidden')) return;
        const c = document.getElementById('exam-watermark');
        if (!c) return;
        const now = new Date();
        const timeString = now.toLocaleTimeString();
        const dateString = now.toLocaleDateString();
        const userString = CURRENT_CANDIDATE_ID || 'STUDENT';

        let html = "";
        for (let i = 0; i < 50; i++) {
            html += `
            <div class="watermark-item">
                <div>ID: ${escapeHtml(userString)}</div>
                <div class="watermark-ts">${dateString} ${timeString}</div>
            </div>`;
        }
        c.innerHTML = html;
        setTimeout(generateWatermark, 60000);
    }

    function toggleCalculator() {
        document.getElementById('calc-modal').classList.toggle('hidden');
        document.getElementById('mobile-menu').classList.add('hidden');
    }
    function togglePaletteMobile() {
        document.getElementById('palette-sidebar').classList.toggle('translate-x-full');
        document.getElementById('palette-backdrop').classList.toggle('hidden');
    }

    function showQuestionPaper() {
        const content = document.getElementById('qp-content');
        const normalizeHtmlImages = (html) => (typeof ImageUtils !== 'undefined' ? ImageUtils.normalizeHtmlImageUrls(html) : html);
        const normalizeImgUrl = (u) => (typeof ImageUtils !== 'undefined' ? ImageUtils.normalizeImageUrl(u) : u);

        content.innerHTML = STATE.flatQuestions.map((q, idx) => {
            const rawImg = (q.imageUrl || q.image || '').trim();
            const imgHtml = rawImg
                ? `<div class="my-2"><img src="${escapeHtml(normalizeImgUrl(rawImg))}" data-raw-src="${escapeHtml(rawImg)}" alt="Question ${idx + 1} Image" referrerpolicy="no-referrer" class="qp-image max-h-48 rounded-lg border border-gray-200 object-contain bg-gray-50"></div>`
                : '';
            return `<div class="mb-4 border-b pb-2"><div class="font-bold text-gray-700 mb-1">Q${idx + 1}. [${escapeHtml(q.sectionName || q.section || '')}] ${q.type}</div><div class="mb-1">${normalizeHtmlImages(q.content)}</div>${imgHtml}</div>`;
        }).join('');

        setupImageLightbox('#qp-content img');

        if (typeof renderMathInElement !== 'undefined') {
            renderMathInElement(content, {
                delimiters: [
                    { left: "$$", right: "$$", display: true },
                    { left: "$", right: "$", display: false },
                    { left: "\\(", right: "\\)", display: false },
                    { left: "\\[", right: "\\]", display: true }
                ],
                throwOnError: false
            });
        }

        document.getElementById('modal-qp').classList.remove('hidden');
    }

    function setupCalculatorDrag() {
        const el = document.getElementById('calc-modal'), h = document.getElementById('calc-header');
        if (!el || !h || el.dataset.dragBound) return;
        el.dataset.dragBound = '1';
        let isDown = false, off = [0, 0];
        const start = (x, y) => {
            const rect = el.getBoundingClientRect();
            el.style.transform = 'none';
            el.style.left = rect.left + 'px';
            el.style.top = rect.top + 'px';
            isDown = true;
            off = [rect.left - x, rect.top - y];
        };
        const move = (x, y) => {
            if (!isDown) return;
            const maxX = Math.max(0, window.innerWidth - el.offsetWidth);
            const maxY = Math.max(0, window.innerHeight - el.offsetHeight);
            const nx = Math.min(maxX, Math.max(0, x + off[0]));
            const ny = Math.min(maxY, Math.max(0, y + off[1]));
            el.style.left = nx + 'px';
            el.style.top = ny + 'px';
        };
        h.addEventListener('mousedown', e => { if (!e.target.closest('button')) start(e.clientX, e.clientY); });
        document.addEventListener('mouseup', () => isDown = false);
        document.addEventListener('mousemove', e => move(e.clientX, e.clientY));
        h.addEventListener('touchstart', e => { if (!e.target.closest('button')) start(e.touches[0].clientX, e.touches[0].clientY); });
        document.addEventListener('touchend', () => isDown = false);
        document.addEventListener('touchmove', e => move(e.touches[0].clientX, e.touches[0].clientY));
    }

    function closeLightbox() { document.getElementById('lightbox-modal').classList.add('hidden'); }
    function setupImageLightbox(selector = '#question-text img, #options-area img') {
        document.querySelectorAll(selector).forEach(img => {
            img.referrerPolicy = 'no-referrer';
            img.onclick = (e) => {
                e.stopPropagation();
                const lightboxImg = document.getElementById('lightbox-img');
                lightboxImg.referrerPolicy = 'no-referrer';
                lightboxImg.src = img.src;
                document.getElementById('lightbox-modal').classList.remove('hidden');
            };

            const rawSrc = img.getAttribute('data-raw-src') || img.getAttribute('src') || img.src;
            const handleFail = (_, isDrive) => {
                if (img.nextElementSibling && img.nextElementSibling.classList.contains('inline-img-error')) return;
                const errBox = document.createElement('div');
                errBox.className = 'inline-img-error text-xs text-red-600 italic text-center p-2 border border-red-200 bg-red-50 rounded mt-2';
                errBox.textContent = isDrive
                    ? 'Image Error (check Google Drive "Anyone with the link" sharing)'
                    : 'Image Error';
                img.insertAdjacentElement('afterend', errBox);
                img.style.display = 'none';
            };

            if (typeof ImageUtils !== 'undefined' && rawSrc) {
                ImageUtils.loadImageWithFallback(img, rawSrc, { onAllFailed: handleFail });
            } else {
                img.onerror = function() {
                    this.onerror = null;
                    handleFail(rawSrc, false);
                };
            }
        });
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', bootstrapApp);
    } else {
        bootstrapApp();
    }
})();
