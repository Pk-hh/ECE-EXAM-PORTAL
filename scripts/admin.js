(function() {
    "use strict";

    // 1. OBFUSCATION UTILS (shared format with student portal)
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

    function escapeHtml(str) {
        return String(str || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    function parseNumOrDefault(val, fallback) {
        if (val === '' || val === null || val === undefined) return fallback;
        const n = Number(val);
        return Number.isFinite(n) ? n : fallback;
    }

    function isChoiceQuestionType(type) {
        const t = String(type || 'MCQ').toUpperCase();
        return t === 'MCQ' || t === 'MSQ';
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
            // 1. Exact option text match
            let idx = cleanOpts.findIndex(o => o && o === tok);
            if (idx < 0) {
                idx = cleanOpts.findIndex(o => o && o.toLowerCase() === tok.toLowerCase());
            }
            if (idx >= 0) {
                indices.add(idx);
                return;
            }
            // 2. Option letter A-D (or A-Z)
            if (/^[A-Za-z]$/.test(tok)) {
                const letterIdx = tok.toUpperCase().charCodeAt(0) - 65;
                if (letterIdx >= 0 && (cleanOpts.length === 0 || letterIdx < cleanOpts.length)) {
                    indices.add(letterIdx);
                }
                return;
            }
            // 3. Numeric 0-based index fallback
            if (/^\d+$/.test(tok)) {
                const n = parseInt(tok, 10);
                if (n >= 0 && (cleanOpts.length === 0 || n < cleanOpts.length)) {
                    indices.add(n);
                }
            }
        });

        return Array.from(indices).sort((a, b) => a - b);
    }

    function syncMsqCheckboxesFromAnswer() {
        const ansVal = document.getElementById('qe-answer')?.value || '';
        const opts = [0, 1, 2, 3].map(i => document.getElementById(`qe-opt-${i}`)?.value.trim() || '');
        const indices = normalizeMsqAnswerIndices(ansVal, opts);
        for (let i = 0; i < 4; i++) {
            const chk = document.getElementById(`qe-msq-chk-${i}`);
            if (chk) chk.checked = indices.includes(i);
        }
    }

    function syncAnswerFromMsqCheckboxes() {
        const letters = [];
        for (let i = 0; i < 4; i++) {
            const chk = document.getElementById(`qe-msq-chk-${i}`);
            if (chk && chk.checked) letters.push(String.fromCharCode(65 + i));
        }
        const ansInp = document.getElementById('qe-answer');
        if (ansInp) ansInp.value = letters.join(', ');
    }

    function updateQuestionTypeUI(type) {
        const isChoice = isChoiceQuestionType(type);
        const isMsq = String(type || '').toUpperCase() === 'MSQ';
        const optContainer = document.getElementById('qe-options-container');
        const typeHint = document.getElementById('qe-options-type-hint');
        const msqHint = document.getElementById('qe-msq-hint');
        const ansInp = document.getElementById('qe-answer');

        if (optContainer) optContainer.style.display = isChoice ? 'block' : 'none';
        if (typeHint) typeHint.innerText = isMsq ? 'MSQ' : 'MCQ';
        if (msqHint) msqHint.classList.toggle('hidden', !isMsq);

        document.querySelectorAll('.qe-msq-chk').forEach(chk => {
            chk.classList.toggle('hidden', !isMsq);
        });

        if (ansInp) {
            if (isMsq) {
                ansInp.placeholder = 'Enter comma-separated options (e.g. A, C) or tick checkboxes above.';
                syncMsqCheckboxesFromAnswer();
            } else if (type === 'NUMERICAL') {
                ansInp.placeholder = 'Enter the numerical answer (e.g. 5 or 3.14).';
            } else {
                ansInp.placeholder = 'For MCQ: enter matching option text (or A/B/C/D).';
            }
        }
    }

    // 2. ADMIN STATE & PAPER HELPERS (Firebase-Only)
    const ADMIN_STATE = {
        currentTab: 'overview',
        papers: [],
        selectedPaperId: null,
        activePaperData: null,
        editingQuestionIdx: -1
    };

    async function syncPapersFromFirebase() {
        if (typeof FirebaseService === 'undefined') return [];
        ADMIN_STATE.papers = await FirebaseService.getPapers();
        return ADMIN_STATE.papers;
    }

    function getPaperOrder() {
        const order = [];
        (ADMIN_STATE.papers || []).forEach(p => {
            const pid = Number(p.id);
            if (pid && !order.includes(pid)) {
                order.push(pid);
            }
        });
        order.sort((a, b) => a - b);
        return order;
    }

    function getPaperById(paperId) {
        return (ADMIN_STATE.papers || []).find(p => String(p.id) === String(paperId)) || null;
    }

    function getSubjectBadgeClass(subjectName) {
        const s = String(subjectName || '').toLowerCase();
        if (s.includes('digital') || s.includes('vlsi')) return 'bg-blue-500/15 text-blue-400';
        if (s.includes('signal') || s.includes('comm')) return 'bg-emerald-500/15 text-emerald-400';
        if (s.includes('analog') || s.includes('device') || s.includes('edc')) return 'bg-purple-500/15 text-purple-400';
        if (s.includes('network') || s.includes('control')) return 'bg-amber-500/15 text-amber-300';
        if (s.includes('electro') || s.includes('micro') || s.includes('embed')) return 'bg-pink-500/15 text-pink-400';
        return 'bg-sky-500/15 text-sky-300';
    }

    // 3. AUTHENTICATION & BOOTSTRAP
    function bootstrapAdmin() {
        setupAdminEventListeners();
        if (typeof FirebaseService !== 'undefined' && FirebaseService.isAdminLoggedIn()) {
            showAdminDashboard();
        } else {
            showLoginScreen();
        }
    }

    function showLoginScreen() {
        const loginEl = document.getElementById('screen-admin-login');
        const dashEl = document.getElementById('screen-admin');
        const passEl = document.getElementById('admin-auth-pass');
        const errEl = document.getElementById('admin-auth-error');
        if (dashEl) dashEl.classList.add('hidden');
        if (loginEl) loginEl.classList.remove('hidden');
        if (errEl) errEl.classList.add('hidden');
        if (passEl) {
            passEl.value = '';
            setTimeout(() => passEl.focus(), 50);
        }
    }

    async function showAdminDashboard() {
        const loginEl = document.getElementById('screen-admin-login');
        const dashEl = document.getElementById('screen-admin');
        if (loginEl) loginEl.classList.add('hidden');
        if (dashEl) dashEl.classList.remove('hidden');

        updateFirebaseStatusBadges();
        try {
            await syncPapersFromFirebase();
        } catch(e) {
            console.error("Firebase paper sync error:", e);
            alert("Unable to load papers from Firebase: " + (e.message || e));
        }
        switchAdminTab(ADMIN_STATE.currentTab || 'overview');
    }

    // 4. EVENT LISTENERS
    function setupAdminEventListeners() {
        const formAuth = document.getElementById('form-admin-auth');
        if (formAuth) {
            formAuth.onsubmit = (e) => {
                e.preventDefault();
                const passInput = document.getElementById('admin-auth-pass');
                const errEl = document.getElementById('admin-auth-error');
                const pass = passInput ? passInput.value.trim() : '';

                if (typeof FirebaseService !== 'undefined' && FirebaseService.loginAdmin(pass)) {
                    if (errEl) errEl.classList.add('hidden');
                    if (passInput) passInput.value = '';
                    showAdminDashboard();
                } else {
                    if (errEl) {
                        errEl.innerText = 'Invalid administrator passcode.';
                        errEl.classList.remove('hidden');
                    }
                    if (passInput) passInput.select();
                }
            };
        }

        const btnLogout = document.getElementById('btn-admin-logout');
        if (btnLogout) {
            btnLogout.onclick = () => {
                if (typeof FirebaseService !== 'undefined') FirebaseService.logoutAdmin();
                showLoginScreen();
            };
        }

        const btnRefreshOverview = document.getElementById('btn-refresh-overview');
        if (btnRefreshOverview) {
            btnRefreshOverview.onclick = async () => {
                try { await syncPapersFromFirebase(); } catch(e) { console.warn(e); }
                renderAdminOverview();
            };
        }

        const btnQuickPaper = document.getElementById('btn-quick-new-paper');
        if (btnQuickPaper) btnQuickPaper.onclick = () => openPaperEditor(null);

        const btnQuickStudent = document.getElementById('btn-quick-add-student');
        if (btnQuickStudent) btnQuickStudent.onclick = () => openStudentEditor(null);

        // Sidebar tabs
        document.querySelectorAll('[data-admin-tab]').forEach(btn => {
            btn.onclick = () => switchAdminTab(btn.getAttribute('data-admin-tab'));
        });

        // Question Editor listeners
        const qeContent = document.getElementById('qe-content');
        if (qeContent) qeContent.addEventListener('input', updateQePreview);

        const qeType = document.getElementById('qe-type');
        if (qeType) {
            qeType.addEventListener('change', (e) => {
                updateQuestionTypeUI(e.target.value);
            });
        }

        document.querySelectorAll('.qe-msq-chk').forEach(chk => {
            chk.addEventListener('change', () => {
                if (document.getElementById('qe-type')?.value === 'MSQ') {
                    syncAnswerFromMsqCheckboxes();
                }
            });
        });

        const qeAnswer = document.getElementById('qe-answer');
        if (qeAnswer) {
            qeAnswer.addEventListener('input', () => {
                if (document.getElementById('qe-type')?.value === 'MSQ') {
                    syncMsqCheckboxesFromAnswer();
                }
            });
        }

        const qeImageUrl = document.getElementById('qe-image-url');
        if (qeImageUrl) {
            qeImageUrl.addEventListener('input', () => {
                updateAdminImagePreview(qeImageUrl.value.trim());
            });
            qeImageUrl.addEventListener('blur', () => {
                const raw = qeImageUrl.value.trim();
                if (raw && typeof ImageUtils !== 'undefined' && ImageUtils.isGoogleDriveUrl(raw)) {
                    const normalized = ImageUtils.normalizeImageUrl(raw);
                    if (normalized !== raw) {
                        qeImageUrl.value = normalized;
                        updateAdminImagePreview(normalized);
                    }
                }
            });
        }

        const bindClick = (id, fn) => {
            const el = document.getElementById(id);
            if (el) el.onclick = fn;
        };

        bindClick('btn-close-qe', closeQuestionEditor);
        bindClick('btn-cancel-qe', closeQuestionEditor);
        bindClick('btn-save-qe', saveQuestionFromEditor);

        bindClick('btn-admin-add-question', () => openQuestionEditor(-1));
        bindClick('btn-admin-add-paper', () => openPaperEditor(null));
        bindClick('btn-admin-toggle-retest', toggleSelectedPaperRetest);
        bindClick('btn-admin-toggle-result', toggleSelectedPaperResult);
        bindClick('btn-admin-toggle-submit-lock', promptSelectedPaperSubmitLock);
        bindClick('btn-retest-enable-all', () => setRetestForAllPapers(true));
        bindClick('btn-retest-disable-all', () => setRetestForAllPapers(false));
        bindClick('btn-result-show-all', () => setResultVisibilityForAllPapers(true));
        bindClick('btn-result-hide-all', () => setResultVisibilityForAllPapers(false));
        bindClick('btn-submit-lock-apply-all', () => {
            const raw = document.getElementById('settings-submit-lock-all-mins')?.value;
            const mins = Math.max(0, Math.min(360, parseInt(raw, 10) || 0));
            setSubmitLockForAllPapers(mins);
        });
        bindClick('btn-submit-lock-clear-all', () => setSubmitLockForAllPapers(0));
        bindClick('btn-admin-edit-paper', () => {
            if (!ADMIN_STATE.selectedPaperId) {
                alert("Please select or create a paper first.");
                return;
            }
            openPaperEditor(ADMIN_STATE.selectedPaperId);
        });

        const btnDelPaper = document.getElementById('btn-admin-del-paper');
        if (btnDelPaper) {
            btnDelPaper.onclick = async (e) => {
                e.preventDefault();
                btnDelPaper.disabled = true;
                try { await deleteSelectedPaper(); } finally { btnDelPaper.disabled = false; }
            };
        }

        bindClick('btn-cancel-pe', () => document.getElementById('modal-paper-editor').classList.add('hidden'));
        const formPe = document.getElementById('form-paper-editor');
        if (formPe) formPe.onsubmit = savePaperFromEditor;

        const peAccessMode = document.getElementById('pe-access-mode');
        if (peAccessMode) {
            peAccessMode.onchange = (e) => {
                const mode = e.target.value;
                document.getElementById('pe-pin-field').classList.toggle('hidden', mode !== 'PIN_PROTECTED');
                document.getElementById('pe-whitelist-field').classList.toggle('hidden', mode !== 'WHITELIST');
            };
        }

        // Paper Sheet Import
        bindClick('btn-admin-import-sheet', openSheetImportModal);
        bindClick('btn-close-sheet-import', () => document.getElementById('modal-sheet-import').classList.add('hidden'));
        bindClick('btn-cancel-sheet-import', () => document.getElementById('modal-sheet-import').classList.add('hidden'));
        bindClick('btn-copy-sheet-template', copySheetTemplate);
        bindClick('btn-dl-sheet-template', downloadSheetTemplateCSV);
        bindClick('btn-dl-sheet-template-xlsx', downloadSheetTemplateXLSX);
        bindClick('btn-parse-sheet', previewParsedSheet);
        bindClick('btn-save-sheet-import', saveSheetImport);

        setupDropzone('dropzone-paper-excel', 'paper-excel-file', 'border-emerald-500', handlePaperExcelUpload);

        // Student Import
        bindClick('btn-admin-import-students', () => {
            document.getElementById('student-paste-area').value = '';
            document.getElementById('student-parse-status').classList.add('hidden');
            document.getElementById('modal-student-import').classList.remove('hidden');
        });
        bindClick('btn-close-student-import', () => document.getElementById('modal-student-import').classList.add('hidden'));
        bindClick('btn-cancel-student-import', () => document.getElementById('modal-student-import').classList.add('hidden'));
        bindClick('btn-copy-student-template', copyStudentTemplate);
        bindClick('btn-dl-student-template-xlsx', downloadStudentTemplateXLSX);
        bindClick('btn-save-student-import', saveStudentImport);

        setupDropzone('dropzone-student-excel', 'student-excel-file', 'border-pink-500', handleStudentExcelUpload);

        // Single Student Editor
        bindClick('btn-admin-add-student', () => openStudentEditor(null));
        bindClick('btn-cancel-st', () => document.getElementById('modal-student-editor').classList.add('hidden'));

        const formSt = document.getElementById('form-student-editor');
        if (formSt) {
            formSt.onsubmit = async (e) => {
                e.preventDefault();
                await saveSingleStudent();
            };
        }

        bindClick('btn-clear-students', async () => {
            if (confirm("Clear ALL authorized students from the Firestore whitelist?")) {
                await FirebaseService.clearStudents();
                await renderAdminStudents();
            }
        });

        // Submissions & Results
        bindClick('btn-cancel-res-edit', () => document.getElementById('modal-result-editor').classList.add('hidden'));
        const formResEdit = document.getElementById('form-result-editor');
        if (formResEdit) formResEdit.onsubmit = saveModifiedResult;
        bindClick('btn-close-sub-view', () => document.getElementById('modal-submission-view').classList.add('hidden'));
        bindClick('btn-export-submissions', exportSubmissionsJSON);
        bindClick('btn-export-submissions-xlsx', exportSubmissionsXLSX);
        bindClick('btn-admin-export-paper', exportActivePaperXLSX);
        bindClick('btn-export-students-xlsx', exportStudentsXLSX);

        // Search & Filter listeners
        const qSearch = document.getElementById('admin-question-search');
        if (qSearch) qSearch.addEventListener('input', renderAdminQuestionsTable);

        const stSearch = document.getElementById('admin-student-search');
        if (stSearch) stSearch.addEventListener('input', renderAdminStudents);

        const stBatch = document.getElementById('admin-student-batch-filter');
        if (stBatch) stBatch.addEventListener('change', renderAdminStudents);

        const subSearch = document.getElementById('admin-sub-search');
        if (subSearch) subSearch.addEventListener('input', renderAdminSubmissions);

        const subPaperFilter = document.getElementById('admin-sub-paper-filter');
        if (subPaperFilter) subPaperFilter.addEventListener('change', renderAdminSubmissions);

        const vioSearch = document.getElementById('admin-vio-search');
        if (vioSearch) vioSearch.addEventListener('input', renderAdminViolations);

        // Violations
        bindClick('btn-clear-violations', clearViolationsLog);

        // Firebase & Settings
        const formFb = document.getElementById('form-firebase-config');
        if (formFb) formFb.onsubmit = saveFirebaseConfigForm;

        bindClick('btn-admin-reset-local', async () => {
            const res = await FirebaseService.resetToDefaultConfig();
            updateFirebaseStatusBadges();
            try { await syncPapersFromFirebase(); } catch(e) {}
            renderAdminSettings();
            alert(res.message || "Reset to default Firebase configuration.");
        });

        bindClick('btn-save-admin-pin', () => {
            const pinEl = document.getElementById('admin-new-pin');
            const pin = pinEl ? pinEl.value.trim() : '';
            if (pin.length < 4) {
                alert("Passcode must be at least 4 characters.");
                return;
            }
            localStorage.setItem("jee_admin_pin", pin);
            if (pinEl) pinEl.value = '';
            alert("Admin passcode updated successfully! Future logins will require this new passcode.");
        });

        // Paper & Subject filters
        const subjFilter = document.getElementById('admin-subject-filter');
        if (subjFilter) subjFilter.onchange = renderAdminQuestionsTable;

        const paperSelect = document.getElementById('admin-paper-select');
        if (paperSelect) {
            paperSelect.onchange = (e) => {
                ADMIN_STATE.selectedPaperId = parseInt(e.target.value, 10) || null;
                ADMIN_STATE.activePaperData = ADMIN_STATE.selectedPaperId ? getPaperById(ADMIN_STATE.selectedPaperId) : null;
                updatePaperAccessTag();
                populateAdminSubjectFilter();
                renderAdminQuestionsTable();
            };
        }
    }

    function setupDropzone(dropzoneId, inputId, activeBorderClass, handler) {
        const dropzone = document.getElementById(dropzoneId);
        const fileInput = document.getElementById(inputId);
        if (!dropzone || !fileInput) return;

        dropzone.onclick = () => fileInput.click();
        fileInput.onchange = (e) => {
            if (e.target.files && e.target.files[0]) handler(e.target.files[0]);
        };
        dropzone.ondragover = (e) => {
            e.preventDefault();
            dropzone.classList.add(activeBorderClass, 'bg-slate-900/90');
        };
        dropzone.ondragleave = () => {
            dropzone.classList.remove(activeBorderClass, 'bg-slate-900/90');
        };
        dropzone.ondrop = (e) => {
            e.preventDefault();
            dropzone.classList.remove(activeBorderClass, 'bg-slate-900/90');
            if (e.dataTransfer.files && e.dataTransfer.files[0]) handler(e.dataTransfer.files[0]);
        };
    }

    // 5. STATUS & TABS
    function updateFirebaseStatusBadges() {
        const isOnline = FirebaseService.isOnline();
        const cfg = FirebaseService.getConfig();
        const badge = document.getElementById('admin-fb-badge');
        const statusText = document.getElementById('admin-fb-status');
        const livePill = document.getElementById('fb-live-pill');
        const desc = document.getElementById('fb-status-desc');

        if (isOnline) {
            if (badge) badge.className = "badge-online text-[10px] font-bold px-2 py-0.5 rounded-full inline-flex items-center gap-1";
            if (statusText) statusText.innerText = "Firebase Connected";
            if (livePill) {
                livePill.className = "badge-online px-3 py-1 rounded-full text-xs font-bold flex items-center gap-1.5";
                livePill.innerHTML = `<span class="w-2 h-2 rounded-full bg-current"></span> Connected (${escapeHtml(cfg.projectId || 'Firestore')})`;
            }
            if (desc) desc.innerText = "Live Cloud Firestore database is active and syncing real-time.";
        } else {
            if (badge) badge.className = "badge-offline text-[10px] font-bold px-2 py-0.5 rounded-full inline-flex items-center gap-1";
            if (statusText) statusText.innerText = "Firebase Disconnected";
            if (livePill) {
                livePill.className = "badge-offline px-3 py-1 rounded-full text-xs font-bold flex items-center gap-1.5";
                livePill.innerHTML = '<span class="w-2 h-2 rounded-full bg-current"></span> Disconnected';
            }
            if (desc) desc.innerText = "Firebase connection is required (no local storage fallback). Enter your Firebase project keys below to connect.";
        }
    }

    function switchAdminTab(tabName) {
        ADMIN_STATE.currentTab = tabName;
        document.querySelectorAll('[data-admin-tab]').forEach(btn => {
            btn.classList.toggle('active', btn.getAttribute('data-admin-tab') === tabName);
        });

        const tabs = ['overview', 'papers', 'students', 'submissions', 'violations', 'settings'];
        tabs.forEach(t => {
            const view = document.getElementById(`admin-view-${t}`);
            if (view) view.classList.toggle('hidden', t !== tabName);
        });

        if (tabName === 'overview') renderAdminOverview();
        else if (tabName === 'papers') renderAdminPapers();
        else if (tabName === 'students') renderAdminStudents();
        else if (tabName === 'submissions') renderAdminSubmissions();
        else if (tabName === 'violations') renderAdminViolations();
        else if (tabName === 'settings') renderAdminSettings();
    }

    // 6. OVERVIEW TAB
    async function renderAdminOverview() {
        let subs = [], vios = [], papers = [], students = [];
        try {
            [subs, vios, papers, students] = await Promise.all([
                FirebaseService.getSubmissions(),
                FirebaseService.getViolations(),
                FirebaseService.getPapers(),
                FirebaseService.getStudents()
            ]);
            ADMIN_STATE.papers = papers;
        } catch(e) {
            console.error("Failed to fetch overview from Firebase:", e);
            alert("Failed to load data from Firebase: " + (e.message || e));
            return;
        }

        const totalSubs = subs.length;
        let avgPct = 0;
        let avgRaw = 0;
        if (totalSubs > 0) {
            const sumPct = subs.reduce((acc, s) => {
                const maxS = Number(s.maxScore) || 100;
                return acc + ((Number(s.score) || 0) / maxS) * 100;
            }, 0);
            const sumRaw = subs.reduce((acc, s) => acc + (Number(s.score) || 0), 0);
            avgPct = Math.round(sumPct / totalSubs);
            avgRaw = Math.round(sumRaw / totalSubs);
        }

        document.getElementById('stat-total-subs').innerText = totalSubs;
        document.getElementById('stat-avg-score').innerText = `${avgPct}%`;
        const avgSubEl = document.getElementById('stat-avg-sub');
        if (avgSubEl) {
            avgSubEl.innerHTML = `<i class="fas fa-chart-line"></i> ${totalSubs > 0 ? `Avg ${avgRaw} pts` : 'Overall Performance'}`;
        }

        const papersEl = document.getElementById('stat-total-papers');
        if (papersEl) papersEl.innerText = papers.length;

        const studSubEl = document.getElementById('stat-total-students-sub');
        if (studSubEl) {
            studSubEl.innerHTML = `<i class="fas fa-book"></i> ${students.length} Whitelisted Students`;
        }

        document.getElementById('stat-total-vios').innerText = vios.length;

        const recentSubsCont = document.getElementById('admin-recent-subs');
        if (recentSubsCont) {
            if (subs.length === 0) {
                recentSubsCont.innerHTML = '<div class="p-3 bg-slate-900/60 rounded-xl text-center text-slate-500">No test submissions yet.</div>';
            } else {
                recentSubsCont.innerHTML = subs.slice(0, 5).map(s => {
                    const timeStr = s.timestamp ? new Date(s.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'Recent';
                    const maxS = s.maxScore || 100;
                    const displayLabel = (s.studentName && s.studentName !== s.candidateId)
                        ? `${s.studentName} (${s.candidateId})`
                        : (s.candidateId || 'Candidate');
                    const avatarChar = (s.studentName || s.candidateId || 'S').charAt(0).toUpperCase();
                    return `
                    <div class="p-2.5 bg-slate-900/70 rounded-xl flex items-center justify-between border border-slate-800">
                        <div class="flex items-center gap-2">
                            <div class="w-6 h-6 rounded-full bg-blue-500/20 text-blue-400 flex items-center justify-center font-bold text-[10px]">${escapeHtml(avatarChar)}</div>
                            <div>
                                <div class="font-bold text-white">${escapeHtml(displayLabel)} &bull; ${escapeHtml(s.paperTitle || ('Paper ' + s.paperId))}</div>
                                <div class="text-[10px] text-slate-500">${timeStr} &bull; ${s.correct || 0} Correct, ${s.wrong || 0} Wrong</div>
                            </div>
                        </div>
                        <div class="font-mono font-bold text-sm ${s.score >= 0 ? 'text-emerald-400' : 'text-red-400'}">${s.score} / ${maxS}</div>
                    </div>`;
                }).join('');
            }
        }

        const recentViosCont = document.getElementById('admin-recent-vios');
        if (recentViosCont) {
            if (vios.length === 0) {
                recentViosCont.innerHTML = '<div class="p-3 bg-slate-900/60 rounded-xl text-center text-slate-500">No security violations logged.</div>';
            } else {
                recentViosCont.innerHTML = vios.slice(0, 5).map(v => {
                    const timeStr = v.timestamp ? new Date(v.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'Recent';
                    return `
                    <div class="p-2.5 bg-slate-900/70 rounded-xl flex items-center justify-between border border-amber-500/15">
                        <div>
                            <div class="font-bold text-amber-300 text-xs">${escapeHtml(v.violationType || 'Security Alert')}</div>
                            <div class="text-[10px] text-slate-500">${escapeHtml(v.candidateId || 'Candidate')} &bull; ${timeStr}</div>
                        </div>
                        <span class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30">Warning ${v.warningCount || 1}/3</span>
                    </div>`;
                }).join('');
            }
        }
    }

    // 7. PAPER & QUESTION MANAGER
    function updatePaperAccessTag() {
        const accessTag = document.getElementById('admin-paper-access-tag');
        if (accessTag) {
            if (!ADMIN_STATE.activePaperData) {
                accessTag.className = 'badge-access-public text-[10px] font-bold px-2 py-0.5 rounded-full';
                accessTag.innerText = 'NONE';
            } else {
                const mode = ADMIN_STATE.activePaperData.accessMode || "PUBLIC";
                accessTag.className = mode === 'PUBLIC' ? 'badge-access-public text-[10px] font-bold px-2 py-0.5 rounded-full'
                    : mode === 'PIN_PROTECTED' ? 'badge-access-pin text-[10px] font-bold px-2 py-0.5 rounded-full'
                    : 'badge-access-whitelist text-[10px] font-bold px-2 py-0.5 rounded-full';
                accessTag.innerText = mode;
            }
        }
        updatePaperRetestTag();
        updatePaperResultTag();
        updatePaperSubmitLockTag();
    }

    function updatePaperRetestTag() {
        const btn = document.getElementById('btn-admin-toggle-retest');
        const label = document.getElementById('admin-paper-retest-label');
        if (!btn || !label) return;
        if (!ADMIN_STATE.activePaperData) {
            btn.classList.add('hidden');
            return;
        }
        btn.classList.remove('hidden');
        const enabled = ADMIN_STATE.activePaperData.allowRetest !== false;
        if (enabled) {
            btn.className = 'text-[10px] font-bold px-2.5 py-1 rounded-full border transition inline-flex items-center gap-1.5 bg-emerald-500/15 text-emerald-300 border-emerald-500/30 hover:bg-emerald-500/25';
            label.innerText = 'RETEST: ENABLED';
        } else {
            btn.className = 'text-[10px] font-bold px-2.5 py-1 rounded-full border transition inline-flex items-center gap-1.5 bg-red-500/15 text-red-300 border-red-500/30 hover:bg-red-500/25';
            label.innerText = 'RETEST: DISABLED';
        }
    }

    function updatePaperResultTag() {
        const btn = document.getElementById('btn-admin-toggle-result');
        const label = document.getElementById('admin-paper-result-label');
        if (!btn || !label) return;
        if (!ADMIN_STATE.activePaperData) {
            btn.classList.add('hidden');
            return;
        }
        btn.classList.remove('hidden');
        const immediate = ADMIN_STATE.activePaperData.showResult !== false;
        if (immediate) {
            btn.className = 'text-[10px] font-bold px-2.5 py-1 rounded-full border transition inline-flex items-center gap-1.5 bg-blue-500/15 text-blue-300 border-blue-500/30 hover:bg-blue-500/25';
            btn.querySelector('i').className = 'fas fa-eye';
            label.innerText = 'RESULT: IMMEDIATE';
        } else {
            btn.className = 'text-[10px] font-bold px-2.5 py-1 rounded-full border transition inline-flex items-center gap-1.5 bg-amber-500/15 text-amber-300 border-amber-500/30 hover:bg-amber-500/25';
            btn.querySelector('i').className = 'fas fa-eye-slash';
            label.innerText = 'RESULT: HIDDEN';
        }
    }

    function getPaperSubmitLockMinutes(paper) {
        return Math.max(0, Math.min(360, parseInt(paper?.submitLockMinutes, 10) || 0));
    }

    function updatePaperSubmitLockTag() {
        const btn = document.getElementById('btn-admin-toggle-submit-lock');
        const label = document.getElementById('admin-paper-submit-lock-label');
        if (!btn || !label) return;
        if (!ADMIN_STATE.activePaperData) {
            btn.classList.add('hidden');
            return;
        }
        btn.classList.remove('hidden');
        const mins = getPaperSubmitLockMinutes(ADMIN_STATE.activePaperData);
        if (mins > 0) {
            btn.className = 'text-[10px] font-bold px-2.5 py-1 rounded-full border transition inline-flex items-center gap-1.5 bg-amber-500/15 text-amber-300 border-amber-500/30 hover:bg-amber-500/25';
            btn.querySelector('i').className = 'fas fa-lock';
            label.innerText = `SUBMIT LOCK: ${mins}m`;
        } else {
            btn.className = 'text-[10px] font-bold px-2.5 py-1 rounded-full border transition inline-flex items-center gap-1.5 bg-slate-800 text-slate-300 border-slate-700 hover:bg-slate-700';
            btn.querySelector('i').className = 'fas fa-lock-open';
            label.innerText = 'SUBMIT LOCK: OFF';
        }
    }

    async function promptSelectedPaperSubmitLock() {
        const paper = ADMIN_STATE.activePaperData || getPaperById(ADMIN_STATE.selectedPaperId);
        if (!paper) {
            alert("Please select or create a paper first.");
            return;
        }
        const current = getPaperSubmitLockMinutes(paper);
        const input = prompt("Disable final submit for how many minutes from exam start? (Enter 0 to allow anytime)", String(current));
        if (input === null) return;
        const parsed = parseInt(input.trim(), 10);
        if (isNaN(parsed) || parsed < 0 || parsed > 360) {
            alert("Please enter a valid number of minutes between 0 and 360.");
            return;
        }
        paper.submitLockMinutes = parsed;
        await FirebaseService.savePaper(paper);
        ADMIN_STATE.activePaperData = paper;
        updatePaperSubmitLockTag();
        if (ADMIN_STATE.currentTab === 'settings') renderAdminSettingsSubmitLockList();
    }

    async function toggleSelectedPaperBoolean(prop) {
        const paper = ADMIN_STATE.activePaperData || getPaperById(ADMIN_STATE.selectedPaperId);
        if (!paper) {
            alert("Please select or create a paper first.");
            return;
        }
        paper[prop] = !(paper[prop] !== false);
        await FirebaseService.savePaper(paper);
        ADMIN_STATE.activePaperData = paper;
        updatePaperRetestTag();
        updatePaperResultTag();
        if (ADMIN_STATE.currentTab === 'settings') {
            renderAdminSettingsRetestList();
            renderAdminSettingsResultList();
        }
    }

    function toggleSelectedPaperRetest() { return toggleSelectedPaperBoolean('allowRetest'); }
    function toggleSelectedPaperResult() { return toggleSelectedPaperBoolean('showResult'); }

    async function setAllPapersBoolean(prop, enabled, messageBuilder) {
        try { await syncPapersFromFirebase(); } catch(e) {}
        const order = getPaperOrder();
        if (order.length === 0) {
            alert("No papers available.");
            return;
        }
        for (const pid of order) {
            const p = getPaperById(pid);
            if (p) {
                p[prop] = !!enabled;
                await FirebaseService.savePaper(p);
                if (ADMIN_STATE.activePaperData && String(ADMIN_STATE.activePaperData.id) === String(pid)) {
                    ADMIN_STATE.activePaperData = p;
                }
            }
        }
        updatePaperRetestTag();
        updatePaperResultTag();
        renderAdminSettingsRetestList();
        renderAdminSettingsResultList();
        alert(messageBuilder(order.length));
    }

    function setRetestForAllPapers(enabled) {
        return setAllPapersBoolean('allowRetest', enabled, (n) => `Retest option ${enabled ? 'ENABLED' : 'DISABLED'} for all ${n} paper(s).`);
    }

    function setResultVisibilityForAllPapers(showImmediate) {
        return setAllPapersBoolean('showResult', showImmediate, (n) => `Student results set to ${showImmediate ? 'SHOW IMMEDIATELY' : 'HIDDEN'} for all ${n} paper(s).`);
    }

    async function setSubmitLockForAllPapers(mins) {
        const cleanMins = Math.max(0, Math.min(360, parseInt(mins, 10) || 0));
        try { await syncPapersFromFirebase(); } catch(e) {}
        const order = getPaperOrder();
        if (order.length === 0) {
            alert("No papers available.");
            return;
        }
        for (const pid of order) {
            const p = getPaperById(pid);
            if (p) {
                p.submitLockMinutes = cleanMins;
                await FirebaseService.savePaper(p);
                if (ADMIN_STATE.activePaperData && String(ADMIN_STATE.activePaperData.id) === String(pid)) {
                    ADMIN_STATE.activePaperData = p;
                }
            }
        }
        updatePaperSubmitLockTag();
        renderAdminSettingsSubmitLockList();
        alert(cleanMins > 0
            ? `Final submit disabled for first ${cleanMins} minute(s) on all ${order.length} paper(s).`
            : `Final submit lock removed (allowed anytime) for all ${order.length} paper(s).`);
    }

    function populateAdminSubjectFilter() {
        const filterEl = document.getElementById('admin-subject-filter');
        if (!filterEl) return;
        const currentVal = filterEl.value || 'ALL';
        const subjects = [];
        if (ADMIN_STATE.activePaperData && ADMIN_STATE.activePaperData.sections) {
            ADMIN_STATE.activePaperData.sections.forEach(sec => {
                if (sec.name && !subjects.includes(sec.name)) subjects.push(sec.name);
            });
        }
        filterEl.innerHTML = `<option value="ALL">All Subjects</option>` +
            subjects.map(s => `<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`).join('');
        filterEl.value = subjects.includes(currentVal) ? currentVal : 'ALL';
    }

    async function renderAdminPapers() {
        const select = document.getElementById('admin-paper-select');
        if (!select) return;

        try {
            await syncPapersFromFirebase();
        } catch(e) {
            console.error("Failed to fetch papers from Firebase:", e);
        }

        const order = getPaperOrder();
        if (order.length === 0) {
            select.innerHTML = `<option value="">No papers available</option>`;
            ADMIN_STATE.selectedPaperId = null;
            ADMIN_STATE.activePaperData = null;
            updatePaperAccessTag();
            populateAdminSubjectFilter();
            const countEl = document.getElementById('admin-question-count');
            if (countEl) countEl.innerText = '0';
            const durEl = document.getElementById('admin-calc-duration');
            if (durEl) durEl.innerText = 'Est. Duration: 0 mins';
            const summaryEl = document.getElementById('admin-subject-summary');
            if (summaryEl) summaryEl.innerHTML = '';
            const tbody = document.getElementById('admin-questions-tbody');
            if (tbody) tbody.innerHTML = `<tr><td colspan="9" class="text-center py-8 text-slate-500 text-xs">No papers created yet. Click "New Paper" or "Import from Excel / Sheets" to create your first ECE exam paper.</td></tr>`;
            return;
        }

        if (!order.includes(ADMIN_STATE.selectedPaperId)) {
            ADMIN_STATE.selectedPaperId = order[0];
        }

        select.innerHTML = order.map(pid => {
            const p = getPaperById(pid);
            const label = p && p.title ? `Paper ${pid}: ${p.title}` : `Paper ${pid}`;
            return `<option value="${pid}" ${pid === ADMIN_STATE.selectedPaperId ? 'selected' : ''}>${escapeHtml(label)}</option>`;
        }).join('');

        ADMIN_STATE.activePaperData = getPaperById(ADMIN_STATE.selectedPaperId);
        updatePaperAccessTag();
        populateAdminSubjectFilter();
        renderAdminQuestionsTable();
    }

    function renderAdminQuestionsTable() {
        const tbody = document.getElementById('admin-questions-tbody');
        if (!tbody || !ADMIN_STATE.activePaperData) return;

        const filter = document.getElementById('admin-subject-filter')?.value || 'ALL';
        const query = (document.getElementById('admin-question-search')?.value || '').trim().toLowerCase();

        let allQuestions = [];
        let totalDurationSec = 0;
        const subjectCounts = {};

        (ADMIN_STATE.activePaperData.sections || []).forEach(sec => {
            (sec.questions || []).forEach((q, idx) => {
                const targetSec = q.timeLimitSec || 120;
                totalDurationSec += targetSec;
                subjectCounts[sec.name] = (subjectCounts[sec.name] || 0) + 1;
                allQuestions.push({ ...q, sectionName: sec.name, globalIdx: allQuestions.length, inSecIdx: idx, timeLimitSec: targetSec });
            });
        });

        const summaryEl = document.getElementById('admin-subject-summary');
        if (summaryEl) {
            summaryEl.innerHTML = Object.entries(subjectCounts).map(([subj, cnt]) =>
                `<span class="px-2 py-0.5 rounded text-[10px] font-semibold ${getSubjectBadgeClass(subj)}">${escapeHtml(subj)}: ${cnt}</span>`
            ).join('');
        }

        const calcDurationEl = document.getElementById('admin-calc-duration');
        if (calcDurationEl) {
            const mins = Math.ceil(totalDurationSec / 60);
            calcDurationEl.innerText = `Est. Duration: ${mins} mins (${totalDurationSec}s total)`;
        }

        if (filter !== 'ALL') {
            allQuestions = allQuestions.filter(q => q.sectionName === filter);
        }
        if (query) {
            allQuestions = allQuestions.filter(q => {
                const text = String(q.content || '').replace(/<[^>]*>?/gm, '').toLowerCase();
                const subj = String(q.sectionName || '').toLowerCase();
                const ans = String(q.answer || (q.answerHash ? deobfuscate(q.answerHash) : '')).toLowerCase();
                return text.includes(query) || subj.includes(query) || ans.includes(query);
            });
        }

        const countEl = document.getElementById('admin-question-count');
        if (countEl) countEl.innerText = allQuestions.length;

        if (allQuestions.length === 0) {
            tbody.innerHTML = `<tr><td colspan="9" class="text-center py-8 text-slate-500 text-xs">${query ? 'No questions match your search.' : 'No questions in this paper yet. Click "Add Question" or import via Excel.'}</td></tr>`;
            return;
        }

        const defaultPos = typeof ADMIN_STATE.activePaperData.marksCorrect === 'number' ? ADMIN_STATE.activePaperData.marksCorrect : 4;
        const defaultNeg = typeof ADMIN_STATE.activePaperData.marksNegative === 'number' ? ADMIN_STATE.activePaperData.marksNegative : -1;

        tbody.innerHTML = allQuestions.map((q, idx) => {
            const plainText = String(q.content || '').replace(/<[^>]*>?/gm, '');
            const truncContent = plainText.substring(0, 60);
            const qPos = typeof q.marksCorrect === 'number' ? q.marksCorrect : defaultPos;
            const qNeg = typeof q.marksNegative === 'number' ? q.marksNegative : defaultNeg;
            const rawImgUrl = q.imageUrl || q.image;
            const imgUrl = (typeof ImageUtils !== 'undefined' && rawImgUrl) ? ImageUtils.normalizeImageUrl(rawImgUrl) : rawImgUrl;
            const imageCell = imgUrl
                ? `<a href="${escapeHtml(imgUrl)}" target="_blank" rel="noopener" class="inline-flex items-center gap-1 text-[10px] text-sky-400 hover:text-sky-300 bg-sky-500/10 px-2 py-0.5 rounded border border-sky-500/20" title="View Question Image"><i class="fas fa-image"></i> View</a>`
                : `<span class="text-slate-600 text-xs">—</span>`;
            const decodedAnswer = q.answer || (q.answerHash ? deobfuscate(q.answerHash) : '—');

            const typeBadgeClass = q.type === 'MSQ'
                ? 'bg-indigo-500/20 text-indigo-300 border border-indigo-500/30'
                : q.type === 'NUMERICAL'
                ? 'bg-pink-500/15 text-pink-300 border border-pink-500/25'
                : 'bg-slate-800 text-slate-300';

            return `
            <tr>
                <td class="font-mono text-slate-400 font-bold">${idx + 1}</td>
                <td><span class="px-2 py-0.5 rounded text-[10px] font-bold ${getSubjectBadgeClass(q.sectionName)}">${escapeHtml(q.sectionName)}</span></td>
                <td><span class="px-1.5 py-0.5 rounded text-[10px] font-bold ${typeBadgeClass}">${escapeHtml(q.type)}</span></td>
                <td class="text-slate-200 text-xs">${escapeHtml(truncContent)}${plainText.length > 60 ? '…' : ''}</td>
                <td>${imageCell}</td>
                <td><span class="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-500/15 text-emerald-300 font-mono">+${qPos} / ${qNeg}</span></td>
                <td class="font-mono text-xs text-sky-400">${q.timeLimitSec}s</td>
                <td class="font-mono text-xs text-amber-300 font-semibold truncate max-w-[120px]" title="${escapeHtml(decodedAnswer)}">${escapeHtml(decodedAnswer)}</td>
                <td class="text-right whitespace-nowrap">
                    <button class="btn-edit-q text-blue-400 hover:text-blue-300 px-1.5 py-1" data-q-idx="${q.globalIdx}" title="Edit Question"><i class="fas fa-edit"></i></button>
                    <button class="btn-del-q text-red-400 hover:text-red-300 px-1.5 py-1" data-q-idx="${q.globalIdx}" title="Delete Question"><i class="fas fa-trash-alt"></i></button>
                </td>
            </tr>`;
        }).join('');

        tbody.querySelectorAll('.btn-edit-q').forEach(btn => {
            btn.onclick = () => openQuestionEditor(parseInt(btn.getAttribute('data-q-idx'), 10));
        });
        tbody.querySelectorAll('.btn-del-q').forEach(btn => {
            btn.onclick = () => deleteQuestionFromPaper(parseInt(btn.getAttribute('data-q-idx'), 10));
        });
    }

    function openQuestionEditor(qIdx) {
        if (!ADMIN_STATE.activePaperData && !ADMIN_STATE.selectedPaperId) {
            alert("Please create or select a paper first.");
            return;
        }
        ADMIN_STATE.editingQuestionIdx = qIdx;
        const modal = document.getElementById('modal-question-editor');
        const title = document.getElementById('qe-modal-title');

        let q = null;
        if (qIdx >= 0 && ADMIN_STATE.activePaperData) {
            let count = 0;
            for (const sec of (ADMIN_STATE.activePaperData.sections || [])) {
                for (const quest of (sec.questions || [])) {
                    if (count === qIdx) { q = { ...quest, sectionName: sec.name }; break; }
                    count++;
                }
                if (q) break;
            }
        }

        const defaultPos = typeof ADMIN_STATE.activePaperData?.marksCorrect === 'number' ? ADMIN_STATE.activePaperData.marksCorrect : 4;
        const defaultNeg = typeof ADMIN_STATE.activePaperData?.marksNegative === 'number' ? ADMIN_STATE.activePaperData.marksNegative : -1;

        if (q) {
            title.innerText = `Edit Question #${qIdx + 1}`;
            document.getElementById('qe-subject').value = q.sectionName || 'Digital Electronics';
            document.getElementById('qe-type').value = q.type || 'MCQ';
            document.getElementById('qe-section').value = q.section || 'Section A';
            document.getElementById('qe-time-sec').value = q.timeLimitSec || 120;
            document.getElementById('qe-content').value = q.content || '';

            const decodedAns = q.answer || (q.answerHash ? deobfuscate(q.answerHash) : '') || (q.options ? q.options[0] : '');
            document.getElementById('qe-answer').value = decodedAns;

            document.getElementById('qe-marks-correct').value = typeof q.marksCorrect === 'number' ? q.marksCorrect : defaultPos;
            document.getElementById('qe-marks-negative').value = typeof q.marksNegative === 'number' ? q.marksNegative : defaultNeg;

            const rawImgUrl = q.imageUrl || q.image || '';
            const imgUrl = (typeof ImageUtils !== 'undefined' && rawImgUrl) ? ImageUtils.normalizeImageUrl(rawImgUrl) : rawImgUrl;
            document.getElementById('qe-image-url').value = imgUrl;
            updateAdminImagePreview(imgUrl);

            for (let i = 0; i < 4; i++) {
                const el = document.getElementById(`qe-opt-${i}`);
                if (el) el.value = (q.options && q.options[i]) ? q.options[i] : '';
            }
            updateQuestionTypeUI(q.type || 'MCQ');
        } else {
            const firstSecName = ADMIN_STATE.activePaperData?.sections?.[0]?.name || 'Digital Electronics';
            title.innerText = "Add New Question";
            document.getElementById('qe-subject').value = firstSecName;
            document.getElementById('qe-type').value = 'MCQ';
            document.getElementById('qe-section').value = 'Section A';
            document.getElementById('qe-time-sec').value = 120;
            document.getElementById('qe-content').value = '';
            document.getElementById('qe-answer').value = '';
            document.getElementById('qe-marks-correct').value = defaultPos;
            document.getElementById('qe-marks-negative').value = defaultNeg;
            document.getElementById('qe-image-url').value = '';
            updateAdminImagePreview('');

            for (let i = 0; i < 4; i++) {
                const el = document.getElementById(`qe-opt-${i}`);
                if (el) el.value = `Option ${String.fromCharCode(65 + i)}`;
                const chk = document.getElementById(`qe-msq-chk-${i}`);
                if (chk) chk.checked = false;
            }
            updateQuestionTypeUI('MCQ');
        }

        updateQePreview();
        modal.classList.remove('hidden');
    }

    function updateAdminImagePreview(rawUrl) {
        const wrap = document.getElementById('qe-image-preview-wrap');
        const img = document.getElementById('qe-image-preview');
        const statusEl = document.getElementById('qe-image-status');
        const url = String(rawUrl || '').trim();

        if (!wrap || !img) return;
        if (!url) {
            wrap.classList.add('hidden');
            if (statusEl) {
                statusEl.classList.add('hidden');
                statusEl.textContent = '';
            }
            if (typeof ImageUtils !== 'undefined') ImageUtils.cancelImageLoad(img);
            else img.removeAttribute('src');
            return;
        }

        wrap.classList.remove('hidden');
        img.classList.remove('hidden');
        if (statusEl) {
            statusEl.className = 'text-[11px] rounded-lg px-2.5 py-1.5 bg-slate-800/80 text-slate-300 border border-slate-700';
            statusEl.textContent = 'Loading image preview...';
            statusEl.classList.remove('hidden');
        }

        const onSuccess = (_, isDrive) => {
            img.classList.remove('hidden');
            if (!statusEl) return;
            if (isDrive) {
                statusEl.className = 'text-[11px] rounded-lg px-2.5 py-1.5 bg-emerald-950/60 text-emerald-300 border border-emerald-800/70';
                statusEl.innerHTML = '<i class="fas fa-check-circle mr-1"></i>Google Drive image loaded (converted to direct URL).';
            } else {
                statusEl.classList.add('hidden');
                statusEl.textContent = '';
            }
        };

        const onFail = (_, isDrive) => {
            img.classList.add('hidden');
            if (!statusEl) return;
            statusEl.className = 'text-[11px] rounded-lg px-2.5 py-1.5 bg-red-950/60 text-red-300 border border-red-800/70';
            statusEl.innerHTML = isDrive
                ? '<i class="fas fa-exclamation-triangle mr-1"></i>Could not load image from Google Drive. In Drive, click <strong>Share → General access → "Anyone with the link"</strong> (Viewer).'
                : '<i class="fas fa-exclamation-triangle mr-1"></i>Could not load image from this URL. Verify the link is public and points directly to an image.';
        };

        if (typeof ImageUtils !== 'undefined') {
            ImageUtils.loadImageWithFallback(img, url, { onSuccess, onAllFailed: onFail });
        } else {
            img.referrerPolicy = 'no-referrer';
            img.onload = () => onSuccess(url, false);
            img.onerror = () => onFail(url, false);
            img.src = url;
        }
    }

    function updateQePreview() {
        const box = document.getElementById('qe-preview-box');
        const rawContent = document.getElementById('qe-content')?.value || '';
        const content = (typeof ImageUtils !== 'undefined') ? ImageUtils.normalizeHtmlImageUrls(rawContent) : rawContent;
        if (!box) return;

        box.innerHTML = content || '<span class="text-slate-500 italic">No content typed yet...</span>';
        box.querySelectorAll('img').forEach(img => {
            const rawSrc = img.getAttribute('src') || img.src;
            if (typeof ImageUtils !== 'undefined' && rawSrc) {
                ImageUtils.loadImageWithFallback(img, rawSrc, {
                    onAllFailed: () => {
                        if (img.nextElementSibling && img.nextElementSibling.classList.contains('inline-img-error')) return;
                        const err = document.createElement('div');
                        err.className = 'inline-img-error text-xs text-red-300 bg-red-950/60 border border-red-800/60 rounded p-2 mt-2';
                        err.textContent = 'Image Error — check URL or Drive sharing permissions';
                        img.insertAdjacentElement('afterend', err);
                        img.style.display = 'none';
                    }
                });
            }
        });
        if (typeof renderMathInElement !== 'undefined') {
            renderMathInElement(box, {
                delimiters: [
                    { left: "$$", right: "$$", display: true },
                    { left: "$", right: "$", display: false },
                    { left: "\\(", right: "\\)", display: false },
                    { left: "\\[", right: "\\]", display: true }
                ],
                throwOnError: false
            });
        }
    }

    function closeQuestionEditor() {
        document.getElementById('modal-question-editor').classList.add('hidden');
    }

    async function saveQuestionFromEditor() {
        const subject = document.getElementById('qe-subject').value.trim() || 'General';
        const type = document.getElementById('qe-type').value;
        const section = document.getElementById('qe-section').value;
        const timeSec = parseInt(document.getElementById('qe-time-sec').value, 10) || 120;
        const rawContent = document.getElementById('qe-content').value.trim();
        const content = (typeof ImageUtils !== 'undefined') ? ImageUtils.normalizeHtmlImageUrls(rawContent) : rawContent;
        const answer = document.getElementById('qe-answer').value.trim();
        const marksCorrect = parseNumOrDefault(document.getElementById('qe-marks-correct').value, 4);
        const marksNegative = parseNumOrDefault(document.getElementById('qe-marks-negative').value, -1);
        const rawImageUrl = document.getElementById('qe-image-url').value.trim();
        const imageUrl = (typeof ImageUtils !== 'undefined') ? ImageUtils.normalizeImageUrl(rawImageUrl) : rawImageUrl;

        if (!content) { alert("Question content cannot be empty."); return; }
        if (!answer) { alert("Please provide a correct answer."); return; }

        let options = [];
        if (isChoiceQuestionType(type)) {
            for (let i = 0; i < 4; i++) {
                const rawOptVal = document.getElementById(`qe-opt-${i}`)?.value.trim();
                const optVal = (typeof ImageUtils !== 'undefined' && rawOptVal) ? ImageUtils.normalizeHtmlImageUrls(rawOptVal) : rawOptVal;
                if (optVal) options.push(optVal);
            }
            if (options.length < 2) { alert(`${type} questions require at least 2 options.`); return; }
            if (type === 'MSQ') {
                const matched = normalizeMsqAnswerIndices(answer, options);
                if (matched.length === 0) {
                    alert("Please select or enter at least one valid option (e.g. A, C) for MSQ.");
                    return;
                }
            }
        }

        const paper = ADMIN_STATE.activePaperData || getPaperById(ADMIN_STATE.selectedPaperId);
        if (!paper) {
            alert("No active paper selected. Please create a paper first.");
            return;
        }
        if (!paper.sections) paper.sections = [];

        const newQ = {
            id: `${subject.replace(/[^a-zA-Z0-9]/g, '').substring(0, 4).toLowerCase() || 'ece'}_p${paper.id}_q${Date.now()}`,
            type: type,
            section: section,
            timeLimitSec: timeSec,
            content: content,
            options: options,
            answer: answer,
            answerHash: obfuscate(answer),
            marksCorrect: marksCorrect,
            marksNegative: marksNegative,
            imageUrl: imageUrl,
            image: imageUrl
        };

        if (ADMIN_STATE.editingQuestionIdx >= 0) {
            // Find and remove from old location (in case subject changed)
            let count = 0;
            let removed = false;
            for (const sec of paper.sections) {
                for (let i = 0; i < sec.questions.length; i++) {
                    if (count === ADMIN_STATE.editingQuestionIdx) {
                        if (sec.name === subject) {
                            sec.questions[i] = newQ;
                        } else {
                            sec.questions.splice(i, 1);
                            let targetSec = paper.sections.find(s => s.name === subject);
                            if (!targetSec) {
                                targetSec = { name: subject, questions: [] };
                                paper.sections.push(targetSec);
                            }
                            targetSec.questions.push(newQ);
                        }
                        removed = true;
                        break;
                    }
                    count++;
                }
                if (removed) break;
            }
            // Remove empty sections
            paper.sections = paper.sections.filter(s => s.questions && s.questions.length > 0);
        } else {
            let targetSec = paper.sections.find(s => s.name === subject);
            if (!targetSec) {
                targetSec = { name: subject, questions: [] };
                paper.sections.push(targetSec);
            }
            targetSec.questions.push(newQ);
        }

        await FirebaseService.savePaper(paper);
        ADMIN_STATE.activePaperData = paper;
        closeQuestionEditor();
        populateAdminSubjectFilter();
        renderAdminQuestionsTable();
        alert("Question saved successfully!");
    }

    async function deleteQuestionFromPaper(qIdx) {
        if (!confirm("Are you sure you want to delete this question?")) return;
        const paper = ADMIN_STATE.activePaperData;
        if (!paper) return;

        let count = 0, found = false;
        for (const sec of (paper.sections || [])) {
            for (let i = 0; i < (sec.questions || []).length; i++) {
                if (count === qIdx) {
                    sec.questions.splice(i, 1);
                    found = true;
                    break;
                }
                count++;
            }
            if (found) break;
        }
        paper.sections = (paper.sections || []).filter(s => s.questions && s.questions.length > 0);

        await FirebaseService.savePaper(paper);
        populateAdminSubjectFilter();
        renderAdminQuestionsTable();
    }

    function openPaperEditor(paperId) {
        const modal = document.getElementById('modal-paper-editor');
        const title = document.getElementById('pe-modal-title');

        if (paperId) {
            const paper = getPaperById(paperId);
            if (!paper) return;
            title.innerText = `Edit Paper #${paperId} Settings & Access`;
            document.getElementById('pe-paper-id').value = paperId;
            document.getElementById('pe-title').value = paper.title || `Brisance Exam Paper ${paperId}`;
            document.getElementById('pe-duration').value = paper.durationMinutes || 90;
            document.getElementById('pe-num-id').value = paperId;
            document.getElementById('pe-num-id').disabled = true;
            const firstQ = (paper.sections || []).flatMap(s => s.questions || [])[0];
            const paperPos = typeof paper.marksCorrect === 'number' ? paper.marksCorrect : (firstQ && typeof firstQ.marksCorrect === 'number' ? firstQ.marksCorrect : 4);
            const paperNeg = typeof paper.marksNegative === 'number' ? paper.marksNegative : (firstQ && typeof firstQ.marksNegative === 'number' ? firstQ.marksNegative : -1);
            document.getElementById('pe-marks-correct').value = firstQ && typeof firstQ.marksCorrect === 'number' ? firstQ.marksCorrect : paperPos;
            document.getElementById('pe-marks-negative').value = firstQ && typeof firstQ.marksNegative === 'number' ? firstQ.marksNegative : paperNeg;
            const applyAllEl = document.getElementById('pe-apply-marks-all');
            if (applyAllEl) applyAllEl.checked = false;

            const mode = paper.accessMode || "PUBLIC";
            document.getElementById('pe-access-mode').value = mode;
            document.getElementById('pe-access-pin').value = paper.accessPin || "";
            document.getElementById('pe-whitelist-ids').value = (paper.allowedCandidates || []).join(', ');
            document.getElementById('pe-pin-field').classList.toggle('hidden', mode !== 'PIN_PROTECTED');
            document.getElementById('pe-whitelist-field').classList.toggle('hidden', mode !== 'WHITELIST');
            const retestSel = document.getElementById('pe-allow-retest');
            if (retestSel) retestSel.value = paper.allowRetest !== false ? 'true' : 'false';
            const showResultSel = document.getElementById('pe-show-result');
            if (showResultSel) showResultSel.value = paper.showResult !== false ? 'true' : 'false';
            const submitLockEl = document.getElementById('pe-submit-lock-minutes');
            if (submitLockEl) submitLockEl.value = getPaperSubmitLockMinutes(paper);
        } else {
            const existingOrder = getPaperOrder();
            const nextId = existingOrder.length > 0 ? Math.max(...existingOrder) + 1 : 1;
            title.innerText = "Create New ECE Exam Paper";
            document.getElementById('pe-paper-id').value = '';
            document.getElementById('pe-title').value = `Brisance Exam ${nextId}`;
            document.getElementById('pe-duration').value = 90;
            document.getElementById('pe-num-id').value = nextId;
            document.getElementById('pe-num-id').disabled = false;
            document.getElementById('pe-marks-correct').value = 4;
            document.getElementById('pe-marks-negative').value = -1;
            document.getElementById('pe-access-mode').value = "PUBLIC";
            document.getElementById('pe-access-pin').value = "";
            document.getElementById('pe-whitelist-ids').value = "";
            document.getElementById('pe-pin-field').classList.add('hidden');
            document.getElementById('pe-whitelist-field').classList.add('hidden');
            const retestSel = document.getElementById('pe-allow-retest');
            if (retestSel) retestSel.value = 'true';
            const showResultSel = document.getElementById('pe-show-result');
            if (showResultSel) showResultSel.value = 'true';
            const submitLockEl = document.getElementById('pe-submit-lock-minutes');
            if (submitLockEl) submitLockEl.value = 0;
        }
        modal.classList.remove('hidden');
    }

    async function savePaperFromEditor(e) {
        e.preventDefault();
        const paperId = parseInt(document.getElementById('pe-num-id').value, 10);
        const title = document.getElementById('pe-title').value.trim();
        const duration = parseInt(document.getElementById('pe-duration').value, 10) || 90;
        const marksCorrect = parseNumOrDefault(document.getElementById('pe-marks-correct').value, 4);
        const marksNegative = parseNumOrDefault(document.getElementById('pe-marks-negative').value, -1);
        const accessMode = document.getElementById('pe-access-mode').value;
        const accessPin = document.getElementById('pe-access-pin').value.trim();
        const whitelistRaw = document.getElementById('pe-whitelist-ids').value.trim();
        const allowedCandidates = whitelistRaw ? whitelistRaw.split(',').map(x => x.trim().toUpperCase()).filter(Boolean) : [];

        if (!paperId || isNaN(paperId)) {
            alert("Please enter a valid Paper Number ID.");
            return;
        }

        let paper = getPaperById(paperId);
        if (!paper) {
            paper = { id: paperId, sections: [] };
        }
        paper.id = paperId;
        paper.title = title;
        paper.durationMinutes = duration;
        paper.marksCorrect = marksCorrect;
        paper.marksNegative = marksNegative;
        paper.accessMode = accessMode;
        paper.accessPin = accessPin;
        paper.allowedCandidates = allowedCandidates;
        const retestEl = document.getElementById('pe-allow-retest');
        paper.allowRetest = retestEl ? (retestEl.value !== 'false') : (paper.allowRetest !== false);
        const showResultEl = document.getElementById('pe-show-result');
        paper.showResult = showResultEl ? (showResultEl.value !== 'false') : (paper.showResult !== false);
        const submitLockEl = document.getElementById('pe-submit-lock-minutes');
        paper.submitLockMinutes = submitLockEl ? Math.max(0, Math.min(360, parseInt(submitLockEl.value, 10) || 0)) : getPaperSubmitLockMinutes(paper);

        const applyAllEl = document.getElementById('pe-apply-marks-all');
        if (applyAllEl && applyAllEl.checked && Array.isArray(paper.sections)) {
            paper.sections.forEach(sec => {
                (sec.questions || []).forEach(q => {
                    q.marksCorrect = marksCorrect;
                    q.marksNegative = marksNegative;
                });
            });
        }

        await FirebaseService.savePaper(paper);
        ADMIN_STATE.selectedPaperId = paperId;
        ADMIN_STATE.activePaperData = paper;
        document.getElementById('modal-paper-editor').classList.add('hidden');
        renderAdminPapers();
        alert(`Paper #${paperId} saved successfully!`);
    }

    async function deleteSelectedPaper() {
        const selectEl = document.getElementById('admin-paper-select');
        const paperId = selectEl ? parseInt(selectEl.value, 10) : ADMIN_STATE.selectedPaperId;

        if (!paperId || isNaN(paperId)) {
            alert("No paper selected to delete.");
            return;
        }
        if (!confirm(`Are you sure you want to DELETE Paper #${paperId}?\nThis cannot be undone.`)) return;

        try {
            await FirebaseService.deletePaper(paperId);
        } catch(err) {
            console.error("Error deleting paper:", err);
            alert("Error deleting paper. Please try again.");
            return;
        }

        const remaining = getPaperOrder();
        ADMIN_STATE.selectedPaperId = remaining.length > 0 ? remaining[0] : null;
        ADMIN_STATE.activePaperData = ADMIN_STATE.selectedPaperId ? getPaperById(ADMIN_STATE.selectedPaperId) : null;

        renderAdminPapers();
        alert(`Paper #${paperId} has been deleted!`);
    }

    // 8. EXCEL & SHEETS PAPER IMPORTER (ANY ECE SUBJECT)
    function openSheetImportModal() {
        const order = getPaperOrder();
        const defaultId = ADMIN_STATE.selectedPaperId || (order.length > 0 ? Math.max(...order) + 1 : 1);
        document.getElementById('sheet-target-paper-id').value = defaultId;
        document.getElementById('sheet-target-title').value = `Brisance Exam Paper ${defaultId}`;
        document.getElementById('sheet-paste-area').value = '';
        document.getElementById('sheet-parse-status').classList.add('hidden');
        document.getElementById('modal-sheet-import').classList.remove('hidden');
    }

    function copySheetTemplate() {
        const sample = `Subject\tType\tSection\tQuestion\tOptionA\tOptionB\tOptionC\tOptionD\tCorrectAnswer\tTimeSeconds\tImageURL\tMarksCorrect\tMarksNegative
Digital Electronics\tMCQ\tSection A\tHow many flip-flops are required to build a mod-16 ripple counter?\t2\t3\t4\t8\t4\t90\t\t4\t-1
Digital Electronics\tMSQ\tSection A\tWhich of the following are sequential logic circuits?\tFlip-Flop\tMultiplexer\tShift Register\tDecoder\tA, C\t120\t\t4\t0
Network Theory\tNUMERICAL\tSection B\tFind the equivalent resistance (in Ohms) of two $10\\,\\Omega$ resistors in parallel.\t\t\t\t\t5\t120\t\t4\t0
Signals & Systems\tMCQ\tSection A\tThe Laplace transform of unit impulse function $\\delta(t)$ is:\t$1$\t$1/s$\t$s$\t$e^{-s}$\t$1$\t90\t\t4\t-1`;

        navigator.clipboard.writeText(sample).then(() => {
            alert("Sample ECE Excel/Sheets template copied to clipboard!");
        });
    }

    function downloadSheetTemplateXLSX() {
        if (typeof XLSX === 'undefined') {
            downloadSheetTemplateCSV();
            return;
        }
        const data = [
            ["Subject", "Type", "Section", "Question", "OptionA", "OptionB", "OptionC", "OptionD", "CorrectAnswer", "TimeSeconds", "ImageURL", "MarksCorrect", "MarksNegative"],
            ["Digital Electronics", "MCQ", "Section A", "How many flip-flops are required to build a mod-16 ripple counter?", "2", "3", "4", "8", "4", 90, "", 4, -1],
            ["Digital Electronics", "MSQ", "Section A", "Which of the following are sequential logic circuits?", "Flip-Flop", "Multiplexer", "Shift Register", "Decoder", "A, C", 120, "", 4, 0],
            ["Network Theory", "NUMERICAL", "Section B", "Find the equivalent resistance (in Ohms) of two $10\\,\\Omega$ resistors in parallel.", "", "", "", "", "5", 120, "", 4, 0],
            ["Signals & Systems", "MCQ", "Section A", "The Laplace transform of unit impulse function $\\delta(t)$ is:", "$1$", "$1/s$", "$s$", "$e^{-s}$", "$1$", 90, "", 4, -1]
        ];
        const ws = XLSX.utils.aoa_to_sheet(data);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, "ECE Questions");
        XLSX.writeFile(wb, "ece_exam_paper_template.xlsx");
    }

    function downloadSheetTemplateCSV() {
        const csvContent = "data:text/csv;charset=utf-8," + encodeURIComponent(
`Subject,Type,Section,Question,OptionA,OptionB,OptionC,OptionD,CorrectAnswer,TimeSeconds,ImageURL,MarksCorrect,MarksNegative
Digital Electronics,MCQ,Section A,"How many flip-flops are required to build a mod-16 ripple counter?",2,3,4,8,4,90,,4,-1
Digital Electronics,MSQ,Section A,"Which of the following are sequential logic circuits?",Flip-Flop,Multiplexer,Shift Register,Decoder,"A, C",120,,4,0
Network Theory,NUMERICAL,Section B,"Find the equivalent resistance (in Ohms) of two 10 Ohm resistors in parallel.",,,,,5,120,,4,0
Signals & Systems,MCQ,Section A,"The Laplace transform of unit impulse function delta(t) is:",1,1/s,s,e^-s,1,90,,4,-1`
        );
        const a = document.createElement('a');
        a.href = csvContent;
        a.download = "ece_exam_paper_template.csv";
        document.body.appendChild(a);
        a.click();
        a.remove();
    }

    function handlePaperExcelUpload(file) {
        if (!file) return;
        const nameDisplay = document.getElementById('paper-file-name-display');
        if (nameDisplay) nameDisplay.innerHTML = `<span class="text-emerald-400 font-bold"><i class="fas fa-check-circle mr-1"></i>Loaded: ${escapeHtml(file.name)} (${(file.size / 1024).toFixed(1)} KB)</span>`;

        const reader = new FileReader();
        reader.onload = function(e) {
            try {
                if (file.name.endsWith('.csv') || file.name.endsWith('.txt')) {
                    document.getElementById('sheet-paste-area').value = e.target.result;
                    previewParsedSheet();
                } else if (typeof XLSX !== 'undefined') {
                    const data = new Uint8Array(e.target.result);
                    const workbook = XLSX.read(data, { type: 'array' });
                    const worksheet = workbook.Sheets[workbook.SheetNames[0]];
                    const csvText = XLSX.utils.sheet_to_csv(worksheet, { FS: '\t' });
                    document.getElementById('sheet-paste-area').value = csvText;
                    previewParsedSheet();
                } else {
                    alert("Excel parser library is still loading, please retry in a moment.");
                }
            } catch(err) {
                console.error("Error reading Excel file:", err);
                alert("Failed to parse Excel file. Please ensure it is a valid .xlsx, .xls, or .csv file.");
            }
        };

        if (file.name.endsWith('.csv') || file.name.endsWith('.txt')) {
            reader.readAsText(file);
        } else {
            reader.readAsArrayBuffer(file);
        }
    }

    function parseSheetText(rawText) {
        const lines = rawText.trim().split(/\r?\n/).filter(line => line.trim().length > 0);
        if (lines.length === 0) return [];

        const firstLine = lines[0];
        let delimiter = '\t';
        if (firstLine.includes('\t')) delimiter = '\t';
        else if (firstLine.includes(';') && !firstLine.includes(',')) delimiter = ';';
        else if (firstLine.includes(',')) delimiter = ',';

        const hasHeader = firstLine.toLowerCase().includes('subject') || firstLine.toLowerCase().includes('question');
        const dataLines = hasHeader ? lines.slice(1) : lines;

        const parsedQuestions = [];
        dataLines.forEach((line, i) => {
            let cols = [];
            if (delimiter === ',') {
                const regex = /(?:,|\n|^)("(?:(?:"")*[^"]*)*"|[^",\n]*|(?:\n|$))/g;
                let match;
                while ((match = regex.exec(line)) !== null && cols.length < 16) {
                    let val = match[1] || '';
                    if (val.startsWith('"') && val.endsWith('"')) val = val.slice(1, -1).replace(/""/g, '"');
                    cols.push(val.trim());
                    if (regex.lastIndex >= line.length) break;
                }
            } else {
                cols = line.split(delimiter).map(c => c.trim());
            }

            if (cols.length >= 4) {
                const subject = cols[0] || 'ECE General';
                const rawType = String(cols[1] || 'MCQ').trim().toUpperCase();
                let type = 'MCQ';
                if (rawType.includes('NUM') || rawType === 'NAT') type = 'NUMERICAL';
                else if (rawType.includes('MSQ') || rawType.includes('MULTI')) type = 'MSQ';
                const section = cols[2] || (type === 'NUMERICAL' ? 'Section B' : 'Section A');
                const rawContent = cols[3] || '';
                const content = (typeof ImageUtils !== 'undefined') ? ImageUtils.normalizeHtmlImageUrls(rawContent) : rawContent;

                let options = [];
                let answer = '';
                let timeSec = 120;

                if (isChoiceQuestionType(type)) {
                    options = [cols[4], cols[5], cols[6], cols[7]]
                        .filter(o => o !== undefined && o !== '')
                        .map(o => (typeof ImageUtils !== 'undefined' ? ImageUtils.normalizeHtmlImageUrls(o) : o));
                    if (options.length === 0) options = ['A', 'B', 'C', 'D'];
                    answer = cols[8] || options[0];
                    timeSec = parseInt(cols[9], 10) || 120;
                } else {
                    answer = cols[8] || cols[4] || '0';
                    timeSec = parseInt(cols[9], 10) || 150;
                }

                const rawImgUrl = String(cols[10] || '').replace(/^["']|["']$/g, '').trim();
                const imageUrl = (typeof ImageUtils !== 'undefined' && rawImgUrl) ? ImageUtils.normalizeImageUrl(rawImgUrl) : rawImgUrl;
                const marksCorrect = parseNumOrDefault(cols[11], 4);
                const marksNegative = parseNumOrDefault(cols[12], -1);

                if (content) {
                    parsedQuestions.push({
                        id: `${subject.replace(/[^a-zA-Z0-9]/g, '').substring(0, 4).toLowerCase() || 'ece'}_imp_q${i + 1}_${Date.now() % 10000}`,
                        subject: subject,
                        type: type,
                        section: section,
                        content: content,
                        options: options,
                        answer: answer,
                        answerHash: obfuscate(answer),
                        timeLimitSec: timeSec,
                        imageUrl: imageUrl,
                        image: imageUrl,
                        marksCorrect: marksCorrect,
                        marksNegative: marksNegative
                    });
                }
            }
        });

        return parsedQuestions;
    }

    function previewParsedSheet() {
        const raw = document.getElementById('sheet-paste-area').value.trim();
        const statusBox = document.getElementById('sheet-parse-status');
        if (!raw) {
            statusBox.className = "p-3 rounded-xl text-xs font-medium bg-red-950/50 border border-red-800 text-red-300";
            statusBox.innerText = "Please upload an Excel/CSV file or paste rows first.";
            statusBox.classList.remove('hidden');
            return;
        }

        const questions = parseSheetText(raw);
        if (questions.length === 0) {
            statusBox.className = "p-3 rounded-xl text-xs font-medium bg-amber-950/50 border border-amber-800 text-amber-300";
            statusBox.innerText = "No valid questions detected. Ensure columns match: Subject, Type, Section, Question, OptionA, OptionB, OptionC, OptionD, CorrectAnswer, TimeSeconds.";
            statusBox.classList.remove('hidden');
            return;
        }

        const countsBySubject = {};
        let totalSec = 0;
        questions.forEach(q => {
            countsBySubject[q.subject] = (countsBySubject[q.subject] || 0) + 1;
            totalSec += q.timeLimitSec;
        });

        const breakdown = Object.entries(countsBySubject)
            .map(([subj, cnt]) => `${cnt} ${escapeHtml(subj)}`)
            .join(', ');
        const estMins = Math.ceil(totalSec / 60);

        statusBox.className = "p-3 rounded-xl text-xs font-medium bg-emerald-950/50 border border-emerald-800 text-emerald-300";
        statusBox.innerHTML = `<strong>Valid Structure:</strong> Parsed <strong>${questions.length} questions</strong> (${breakdown}). Estimated duration: <strong>${estMins} minutes</strong>. Ready to save!`;
        statusBox.classList.remove('hidden');
    }

    async function saveSheetImport() {
        const raw = document.getElementById('sheet-paste-area').value.trim();
        const paperId = parseInt(document.getElementById('sheet-target-paper-id').value, 10) || 1;
        const paperTitle = document.getElementById('sheet-target-title').value.trim() || `Brisance Exam Paper ${paperId}`;
        const questions = parseSheetText(raw);

        if (questions.length === 0) {
            alert("No questions to import. Please check your uploaded file or pasted data.");
            return;
        }

        const totalSec = questions.reduce((sum, q) => sum + q.timeLimitSec, 0);
        const durationMins = Math.max(10, Math.ceil(totalSec / 60));

        // Group dynamically by any subject name
        const sectionMap = new Map();
        questions.forEach(q => {
            const key = q.subject.trim() || 'ECE General';
            if (!sectionMap.has(key)) sectionMap.set(key, []);
            sectionMap.get(key).push(q);
        });

        const sections = Array.from(sectionMap.entries()).map(([name, qs]) => ({
            name,
            questions: qs
        }));

        const existingPaper = getPaperById(paperId);
        const importedPos = typeof questions[0]?.marksCorrect === 'number' ? questions[0].marksCorrect : (existingPaper?.marksCorrect ?? 4);
        const importedNeg = typeof questions[0]?.marksNegative === 'number' ? questions[0].marksNegative : (existingPaper?.marksNegative ?? -1);
        const newPaper = {
            id: paperId,
            title: paperTitle,
            durationMinutes: durationMins,
            marksCorrect: importedPos,
            marksNegative: importedNeg,
            accessMode: existingPaper?.accessMode || "PUBLIC",
            accessPin: existingPaper?.accessPin || "",
            allowedCandidates: existingPaper?.allowedCandidates || [],
            allowRetest: existingPaper ? (existingPaper.allowRetest !== false) : true,
            showResult: existingPaper ? (existingPaper.showResult !== false) : true,
            submitLockMinutes: existingPaper ? getPaperSubmitLockMinutes(existingPaper) : 0,
            sections: sections
        };

        await FirebaseService.savePaper(newPaper);
        document.getElementById('modal-sheet-import').classList.add('hidden');
        ADMIN_STATE.selectedPaperId = paperId;
        ADMIN_STATE.activePaperData = newPaper;
        renderAdminPapers();
        alert(`Successfully imported ${questions.length} questions across ${sections.length} subject(s) into Paper #${paperId}!`);
    }

    // 9. STUDENT WHITELIST MANAGER
    function copyStudentTemplate() {
        const sample = `CandidateID\tCandidateName\tAllowedPapers\tBatch\tEmail
22ECE001\tRahul Sharma\tALL\tECE-A\trahul@example.com
22ECE002\tPriya Patel\t1,2,3\tECE-A\tpriya@example.com
22ECE003\tAmit Verma\t1\tECE-B\tamit@example.com`;
        navigator.clipboard.writeText(sample).then(() => {
            alert("Sample Student Whitelist template copied to clipboard!");
        });
    }

    function downloadStudentTemplateXLSX() {
        if (typeof XLSX === 'undefined') {
            copyStudentTemplate();
            return;
        }
        const data = [
            ["CandidateID", "CandidateName", "AllowedPapers", "Batch", "Email"],
            ["22ECE001", "Rahul Sharma", "ALL", "ECE-A", "rahul@example.com"],
            ["22ECE002", "Priya Patel", "1,2,3", "ECE-A", "priya@example.com"],
            ["22ECE003", "Amit Verma", "1", "ECE-B", "amit@example.com"]
        ];
        const ws = XLSX.utils.aoa_to_sheet(data);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, "ECE Students");
        XLSX.writeFile(wb, "ece_student_whitelist_template.xlsx");
    }

    function handleStudentExcelUpload(file) {
        if (!file) return;
        const nameDisplay = document.getElementById('student-file-name-display');
        if (nameDisplay) nameDisplay.innerHTML = `<span class="text-pink-400 font-bold"><i class="fas fa-check-circle mr-1"></i>Loaded: ${escapeHtml(file.name)} (${(file.size / 1024).toFixed(1)} KB)</span>`;

        const reader = new FileReader();
        reader.onload = function(e) {
            try {
                let text = '';
                if (file.name.endsWith('.csv') || file.name.endsWith('.txt')) {
                    text = e.target.result;
                } else if (typeof XLSX !== 'undefined') {
                    const data = new Uint8Array(e.target.result);
                    const workbook = XLSX.read(data, { type: 'array' });
                    const worksheet = workbook.Sheets[workbook.SheetNames[0]];
                    text = XLSX.utils.sheet_to_csv(worksheet, { FS: '\t' });
                } else {
                    alert("Excel library still loading, please retry in a moment.");
                    return;
                }
                document.getElementById('student-paste-area').value = text;
                const students = parseStudentText(text);
                const statusBox = document.getElementById('student-parse-status');
                if (statusBox) {
                    statusBox.className = "p-3 rounded-xl text-xs font-medium bg-pink-950/50 border border-pink-800 text-pink-300";
                    statusBox.innerHTML = `<strong>Loaded ${students.length} students</strong> from ${escapeHtml(file.name)}. Click "Save Whitelist" to persist.`;
                    statusBox.classList.remove('hidden');
                }
            } catch(err) {
                console.error("Error reading student Excel file:", err);
                alert("Failed to parse student file.");
            }
        };

        if (file.name.endsWith('.csv') || file.name.endsWith('.txt')) {
            reader.readAsText(file);
        } else {
            reader.readAsArrayBuffer(file);
        }
    }

    function parseStudentText(rawText) {
        const lines = rawText.trim().split(/\r?\n/).filter(line => line.trim().length > 0);
        if (lines.length === 0) return [];

        const firstLine = lines[0];
        let delimiter = '\t';
        if (firstLine.includes('\t')) delimiter = '\t';
        else if (firstLine.includes(';') && !firstLine.includes(',')) delimiter = ';';
        else if (firstLine.includes(',')) delimiter = ',';

        const headerCols = firstLine.split(delimiter).map(c => c.trim().toLowerCase().replace(/[^a-z0-9]/g, ''));
        const hasHeader = headerCols.some(h => ['candidateid', 'rollno', 'rollnumber', 'regno', 'studentname', 'candidatename', 'name'].includes(h));

        let idxId = 0, idxName = 1, idxPapers = 2, idxBatch = 3, idxEmail = 4;
        if (hasHeader) {
            const findCol = (names, fallback) => {
                const found = headerCols.findIndex(h => names.includes(h));
                return found >= 0 ? found : fallback;
            };
            idxId = findCol(['candidateid', 'rollno', 'rollnumber', 'regno', 'studentid', 'id'], 0);
            idxName = findCol(['candidatename', 'studentname', 'name', 'fullname'], 1);
            idxPapers = findCol(['allowedpapers', 'papers', 'allowed'], 2);
            idxBatch = findCol(['batch', 'class', 'section', 'branch'], 3);
            idxEmail = findCol(['email', 'mail', 'phone', 'contact'], 4);
        }

        const dataLines = hasHeader ? lines.slice(1) : lines;
        const students = [];
        dataLines.forEach(line => {
            const cols = line.split(delimiter).map(c => c.trim());
            const rawId = cols[idxId] || '';
            if (rawId) {
                students.push({
                    candidateId: rawId.toUpperCase(),
                    name: cols[idxName] || 'Student',
                    allowedPapers: cols[idxPapers] || 'ALL',
                    batch: cols[idxBatch] || 'ECE',
                    email: cols[idxEmail] || ''
                });
            }
        });

        return students;
    }

    async function saveStudentImport() {
        const raw = document.getElementById('student-paste-area').value.trim();
        const students = parseStudentText(raw);

        if (students.length === 0) {
            alert("No candidate rows detected.");
            return;
        }

        await FirebaseService.saveStudents(students);
        document.getElementById('modal-student-import').classList.add('hidden');
        await renderAdminStudents();
        alert(`Successfully imported ${students.length} authorized students!`);
    }

    async function openStudentEditor(existingCandidateId) {
        const titleEl = document.getElementById('st-modal-title');
        const origInp = document.getElementById('st-editing-original-id');
        const idInp = document.getElementById('st-candidate-id');
        const nameInp = document.getElementById('st-name');
        const papersInp = document.getElementById('st-papers');
        const batchInp = document.getElementById('st-batch');
        const emailInp = document.getElementById('st-email');

        if (existingCandidateId) {
            const students = await FirebaseService.getStudents();
            const st = students.find(s => String(s.candidateId).toUpperCase() === String(existingCandidateId).toUpperCase());
            if (!st) return;
            titleEl.innerText = `Edit Student: ${st.candidateId}`;
            origInp.value = st.candidateId;
            idInp.value = st.candidateId;
            nameInp.value = st.name || '';
            papersInp.value = st.allowedPapers || 'ALL';
            batchInp.value = st.batch || '';
            emailInp.value = st.email || '';
        } else {
            titleEl.innerText = 'Add Student to Whitelist';
            origInp.value = '';
            idInp.value = '';
            nameInp.value = '';
            papersInp.value = 'ALL';
            batchInp.value = 'ECE-A';
            emailInp.value = '';
        }
        document.getElementById('modal-student-editor').classList.remove('hidden');
    }

    async function saveSingleStudent() {
        const origId = (document.getElementById('st-editing-original-id')?.value || '').trim().toUpperCase();
        const candIdInput = document.getElementById('st-candidate-id');
        const candId = candIdInput ? candIdInput.value.trim().toUpperCase() : '';
        const name = (document.getElementById('st-name')?.value || '').trim() || 'Student';
        const papers = (document.getElementById('st-papers')?.value || '').trim() || 'ALL';
        const batch = (document.getElementById('st-batch')?.value || '').trim() || 'ECE';
        const email = (document.getElementById('st-email')?.value || '').trim();

        if (!candId) {
            alert("Please enter a Roll Number / Candidate ID.");
            if (candIdInput) candIdInput.focus();
            return;
        }

        const btn = document.getElementById('btn-save-single-student');
        if (btn) { btn.disabled = true; btn.innerText = 'Saving...'; }

        try {
            if (origId && origId !== candId) {
                await FirebaseService.deleteStudent(origId);
            }
            await FirebaseService.saveStudents([{
                candidateId: candId,
                name: name,
                allowedPapers: papers,
                batch: batch,
                email: email
            }]);

            document.getElementById('modal-student-editor').classList.add('hidden');
            await renderAdminStudents();
            alert(`Student "${candId}" saved successfully!`);
        } catch(err) {
            console.error('Error saving student:', err);
            alert('Error saving student. Please try again.');
        } finally {
            if (btn) { btn.disabled = false; btn.innerText = 'Save Student'; }
        }
    }

    async function renderAdminStudents() {
        const tbody = document.getElementById('admin-students-tbody');
        if (!tbody) return;

        const students = await FirebaseService.getStudents();

        // Populate batch filter options dynamically
        const batchFilterEl = document.getElementById('admin-student-batch-filter');
        let selectedBatch = 'ALL';
        if (batchFilterEl) {
            selectedBatch = batchFilterEl.value || 'ALL';
            const batches = [...new Set(students.map(s => String(s.batch || '').trim()).filter(Boolean))].sort();
            batchFilterEl.innerHTML = `<option value="ALL">All Batches</option>` +
                batches.map(b => `<option value="${escapeHtml(b)}">${escapeHtml(b)}</option>`).join('');
            batchFilterEl.value = batches.includes(selectedBatch) ? selectedBatch : 'ALL';
            selectedBatch = batchFilterEl.value;
        }

        const query = (document.getElementById('admin-student-search')?.value || '').trim().toLowerCase();
        const filtered = students.filter(st => {
            if (selectedBatch !== 'ALL' && String(st.batch || '').trim() !== selectedBatch) return false;
            if (!query) return true;
            return String(st.candidateId || '').toLowerCase().includes(query) ||
                String(st.name || '').toLowerCase().includes(query) ||
                String(st.batch || '').toLowerCase().includes(query) ||
                String(st.email || '').toLowerCase().includes(query);
        });

        const countEl = document.getElementById('admin-student-count');
        if (countEl) countEl.innerText = filtered.length === students.length ? students.length : `${filtered.length}/${students.length}`;

        if (filtered.length === 0) {
            tbody.innerHTML = `<tr><td colspan="6" class="text-center py-6 text-slate-500 text-xs">${students.length === 0 ? 'No authorized candidates registered yet. Click "Import from Excel / Sheets" or "Add Student".' : 'No students match your search/filter.'}</td></tr>`;
            return;
        }

        tbody.innerHTML = filtered.map(st => `
            <tr>
                <td class="font-bold text-white font-mono">${escapeHtml(st.candidateId)}</td>
                <td class="text-slate-200 text-xs">${escapeHtml(st.name || '—')}</td>
                <td><span class="px-2 py-0.5 rounded text-[10px] font-bold ${st.allowedPapers === 'ALL' ? 'bg-emerald-500/15 text-emerald-400' : 'bg-purple-500/15 text-purple-400'}">${escapeHtml(st.allowedPapers || 'ALL')}</span></td>
                <td class="text-slate-400 text-xs">${escapeHtml(st.batch || '—')}</td>
                <td class="text-slate-400 text-xs">${escapeHtml(st.email || '—')}</td>
                <td class="text-right whitespace-nowrap">
                    <button class="btn-edit-student text-blue-400 hover:text-blue-300 px-2 py-1 text-xs" data-cand-id="${escapeHtml(st.candidateId)}" title="Edit Student"><i class="fas fa-edit"></i></button>
                    <button class="btn-del-student text-red-400 hover:text-red-300 px-2 py-1 text-xs" data-cand-id="${escapeHtml(st.candidateId)}" title="Remove Access"><i class="fas fa-trash-alt"></i></button>
                </td>
            </tr>
        `).join('');

        tbody.querySelectorAll('.btn-edit-student').forEach(btn => {
            btn.onclick = () => openStudentEditor(btn.getAttribute('data-cand-id'));
        });
        tbody.querySelectorAll('.btn-del-student').forEach(btn => {
            btn.onclick = async () => {
                const cid = btn.getAttribute('data-cand-id');
                if (confirm(`Remove candidate "${cid}" from whitelist?`)) {
                    await FirebaseService.deleteStudent(cid);
                    renderAdminStudents();
                }
            };
        });
    }

    // 10. SUBMISSIONS & RESULTS
    function formatDurationSec(totalSec) {
        const sec = Math.max(0, parseInt(totalSec, 10) || 0);
        if (!sec) return '—';
        const m = Math.floor(sec / 60);
        const s = sec % 60;
        return `${m}m ${String(s).padStart(2, '0')}s`;
    }

    function getFilteredSubmissions(subs) {
        const query = (document.getElementById('admin-sub-search')?.value || '').trim().toLowerCase();
        const paperFilter = document.getElementById('admin-sub-paper-filter')?.value || 'ALL';
        return subs.filter(s => {
            if (paperFilter !== 'ALL' && String(s.paperId) !== paperFilter) return false;
            if (!query) return true;
            return String(s.candidateId || '').toLowerCase().includes(query) ||
                String(s.studentName || '').toLowerCase().includes(query) ||
                String(s.paperTitle || '').toLowerCase().includes(query);
        });
    }

    async function renderAdminSubmissions() {
        const tbody = document.getElementById('admin-submissions-tbody');
        if (!tbody) return;

        const subs = await FirebaseService.getSubmissions();

        // Populate paper filter options
        const paperFilterEl = document.getElementById('admin-sub-paper-filter');
        if (paperFilterEl) {
            const cur = paperFilterEl.value || 'ALL';
            const paperMap = new Map();
            subs.forEach(s => {
                const pid = String(s.paperId ?? '');
                if (pid && !paperMap.has(pid)) paperMap.set(pid, s.paperTitle || `Paper ${pid}`);
            });
            paperFilterEl.innerHTML = `<option value="ALL">All Papers</option>` +
                Array.from(paperMap.entries()).map(([pid, title]) => `<option value="${escapeHtml(pid)}">${escapeHtml(title)}</option>`).join('');
            paperFilterEl.value = paperMap.has(cur) ? cur : 'ALL';
        }

        const filtered = getFilteredSubmissions(subs);
        const countEl = document.getElementById('admin-sub-count');
        if (countEl) countEl.innerText = filtered.length;

        if (filtered.length === 0) {
            tbody.innerHTML = `<tr><td colspan="7" class="text-center py-6 text-slate-500 text-xs">${subs.length === 0 ? 'No exam submissions recorded yet.' : 'No submissions match your filter.'}</td></tr>`;
            return;
        }

        tbody.innerHTML = filtered.map(s => {
            const dateStr = s.timestamp ? new Date(s.timestamp).toLocaleString() : 'N/A';
            const studentLabel = (s.studentName && s.studentName !== s.candidateId)
                ? `${s.studentName} (${s.candidateId})`
                : (s.candidateId || 'Candidate');
            const maxS = Number(s.maxScore) || 100;
            const pct = Math.round(((Number(s.score) || 0) / maxS) * 100);
            return `
            <tr>
                <td class="font-bold text-white"><i class="fas fa-user-circle text-blue-400 mr-1.5"></i>${escapeHtml(studentLabel)}</td>
                <td class="text-slate-300 text-xs">${escapeHtml(s.paperTitle || ('Paper ' + s.paperId))}</td>
                <td class="font-mono font-bold text-sm ${s.score >= 0 ? 'text-emerald-400' : 'text-red-400'}">${s.score} / ${maxS} <span class="text-[10px] text-slate-400 font-normal">(${pct}%)</span></td>
                <td class="text-xs font-semibold"><span class="text-emerald-400">${s.correct || 0}</span> <span class="text-slate-500">/</span> <span class="text-red-400">${s.wrong || 0}</span></td>
                <td class="text-slate-400 text-xs font-mono">${formatDurationSec(s.timeTakenSeconds)}</td>
                <td class="text-slate-400 text-xs">${dateStr}</td>
                <td class="text-right whitespace-nowrap">
                    <button class="btn-view-sub text-blue-400 hover:text-blue-300 text-xs font-semibold px-2 py-1 bg-blue-500/10 rounded-lg border border-blue-500/20 mr-1" data-sub-id="${escapeHtml(s.id)}" title="View Answers">
                        <i class="fas fa-eye"></i>
                    </button>
                    <button class="btn-edit-sub text-amber-400 hover:text-amber-300 text-xs font-semibold px-2 py-1 bg-amber-500/10 rounded-lg border border-amber-500/20 mr-1" data-sub-id="${escapeHtml(s.id)}" title="Modify Result">
                        <i class="fas fa-edit"></i>
                    </button>
                    <button class="btn-del-sub text-red-400 hover:text-red-300 text-xs font-semibold px-2 py-1 bg-red-500/10 rounded-lg border border-red-500/20" data-sub-id="${escapeHtml(s.id)}" title="Delete Result">
                        <i class="fas fa-trash-alt"></i>
                    </button>
                </td>
            </tr>`;
        }).join('');

        tbody.querySelectorAll('.btn-view-sub').forEach(btn => {
            btn.onclick = () => viewSubmissionDetails(btn.getAttribute('data-sub-id'));
        });
        tbody.querySelectorAll('.btn-edit-sub').forEach(btn => {
            btn.onclick = () => openResultEditor(btn.getAttribute('data-sub-id'));
        });
        tbody.querySelectorAll('.btn-del-sub').forEach(btn => {
            btn.onclick = () => deleteSubmissionRecord(btn.getAttribute('data-sub-id'));
        });
    }

    async function openResultEditor(subId) {
        const subs = await FirebaseService.getSubmissions();
        const sub = subs.find(s => s.id === subId);
        if (!sub) return;

        document.getElementById('res-edit-id').value = subId;
        const candLabel = (sub.studentName && sub.studentName !== sub.candidateId)
            ? `${sub.studentName} (${sub.candidateId})`
            : (sub.candidateId || 'Candidate');
        document.getElementById('res-edit-candidate').value = `${candLabel} • ${sub.paperTitle || ('Paper ' + sub.paperId)}`;
        document.getElementById('res-edit-score').value = sub.score !== undefined ? sub.score : 0;
        document.getElementById('res-edit-correct').value = sub.correct !== undefined ? sub.correct : 0;
        document.getElementById('res-edit-wrong').value = sub.wrong !== undefined ? sub.wrong : 0;
        document.getElementById('res-edit-notes').value = sub.adminNotes || '';

        document.getElementById('modal-result-editor').classList.remove('hidden');
    }

    async function saveModifiedResult(e) {
        e.preventDefault();
        const subId = document.getElementById('res-edit-id').value;
        const score = parseNumOrDefault(document.getElementById('res-edit-score').value, 0);
        const correct = parseInt(document.getElementById('res-edit-correct').value, 10) || 0;
        const wrong = parseInt(document.getElementById('res-edit-wrong').value, 10) || 0;
        const notes = document.getElementById('res-edit-notes').value.trim();

        await FirebaseService.updateSubmission(subId, {
            score: score,
            correct: correct,
            wrong: wrong,
            adminNotes: notes
        });

        document.getElementById('modal-result-editor').classList.add('hidden');
        renderAdminSubmissions();
        alert("Result modified and updated successfully!");
    }

    async function deleteSubmissionRecord(subId) {
        if (!confirm("Are you sure you want to DELETE this student submission record?")) return;
        await FirebaseService.deleteSubmission(subId);
        renderAdminSubmissions();
    }

    async function viewSubmissionDetails(subId) {
        const subs = await FirebaseService.getSubmissions();
        const sub = subs.find(s => s.id === subId);
        if (!sub) return;

        const candLabel = (sub.studentName && sub.studentName !== sub.candidateId)
            ? `${sub.studentName} (${sub.candidateId})`
            : (sub.candidateId || 'Student');
        document.getElementById('sub-view-candidate').innerText = `Candidate: ${candLabel}`;
        document.getElementById('sub-view-meta').innerText = `${sub.paperTitle || 'Brisance Exam'} • Score: ${sub.score}/${sub.maxScore || 100} • ${sub.correct || 0} Correct, ${sub.wrong || 0} Incorrect`;

        const cont = document.getElementById('sub-view-answers');
        if (cont) {
            if (!sub.answers || Object.keys(sub.answers).length === 0) {
                cont.innerHTML = '<p class="text-slate-500 italic">No answers recorded.</p>';
            } else {
                const keys = Object.keys(sub.answers);
                cont.innerHTML = keys.map((qId, i) => {
                    const ans = sub.answers[qId];
                    let val = 'Skipped';
                    if (Array.isArray(ans.value)) {
                        val = ans.value.length > 0 ? ans.value.map(idx => String.fromCharCode(65 + Number(idx))).join(', ') : 'Skipped';
                    } else if (ans.value !== null && ans.value !== '') {
                        val = ans.value;
                    }
                    const timeSpent = ans.timeSpentSec ? `Time spent: ${ans.timeSpentSec}s` : '';
                    return `
                    <div class="p-2.5 bg-slate-800/80 rounded-xl border border-slate-700/60 flex items-center justify-between">
                        <div>
                            <span class="font-bold text-white">Q${i + 1} (${escapeHtml(qId)})</span>
                            <span class="text-slate-400 ml-2">Marked: <strong class="text-blue-400 font-mono">${escapeHtml(val)}</strong></span>
                            ${timeSpent ? `<span class="text-sky-400 text-[10px] ml-2 font-mono">(${timeSpent})</span>` : ''}
                        </div>
                        <span class="px-2 py-0.5 rounded text-[10px] font-bold ${String(ans.status).includes('answered') ? 'bg-emerald-500/15 text-emerald-400' : 'bg-slate-700 text-slate-400'}">${escapeHtml(ans.status)}</span>
                    </div>`;
                }).join('');
            }
        }

        document.getElementById('modal-submission-view').classList.remove('hidden');
    }

    async function exportSubmissionsJSON() {
        const subs = await FirebaseService.getSubmissions();
        const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(subs, null, 2));
        const a = document.createElement('a');
        a.setAttribute("href", dataStr);
        a.setAttribute("download", `brisance_exam_submissions_${Date.now()}.json`);
        document.body.appendChild(a);
        a.click();
        a.remove();
    }

    async function exportSubmissionsXLSX() {
        const subs = getFilteredSubmissions(await FirebaseService.getSubmissions());
        if (subs.length === 0) {
            alert("No submissions to export.");
            return;
        }
        const rows = [
            ["Roll No", "Student Name", "Paper ID", "Paper Title", "Score", "Max Score", "Percentage", "Correct", "Wrong", "Time Taken (s)", "Submitted At", "Admin Notes"]
        ];
        subs.forEach(s => {
            const maxS = Number(s.maxScore) || 100;
            const pct = Math.round(((Number(s.score) || 0) / maxS) * 100);
            rows.push([
                s.candidateId || "",
                s.studentName || "",
                s.paperId || "",
                s.paperTitle || "",
                s.score ?? 0,
                maxS,
                pct + "%",
                s.correct ?? 0,
                s.wrong ?? 0,
                s.timeTakenSeconds ?? 0,
                s.timestamp ? new Date(s.timestamp).toLocaleString() : "",
                s.adminNotes || ""
            ]);
        });
        if (typeof XLSX === 'undefined') {
            alert("Excel export library not loaded.");
            return;
        }
        const ws = XLSX.utils.aoa_to_sheet(rows);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, "Submissions");
        XLSX.writeFile(wb, `brisance_submissions_${Date.now()}.xlsx`);
    }

    async function exportStudentsXLSX() {
        const students = await FirebaseService.getStudents();
        if (students.length === 0) {
            alert("No students in whitelist to export.");
            return;
        }
        const rows = [["CandidateID", "CandidateName", "AllowedPapers", "Batch", "Email"]];
        students.forEach(st => {
            rows.push([st.candidateId || "", st.name || "", st.allowedPapers || "ALL", st.batch || "", st.email || ""]);
        });
        if (typeof XLSX === 'undefined') {
            alert("Excel export library not loaded.");
            return;
        }
        const ws = XLSX.utils.aoa_to_sheet(rows);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, "Students");
        XLSX.writeFile(wb, `brisance_students_${Date.now()}.xlsx`);
    }

    function exportActivePaperXLSX() {
        const paper = ADMIN_STATE.activePaperData;
        if (!paper || !paper.sections || paper.sections.length === 0) {
            alert("No active paper with questions to export.");
            return;
        }
        const rows = [["Subject", "Type", "Section", "Question", "OptionA", "OptionB", "OptionC", "OptionD", "CorrectAnswer", "TimeSeconds", "ImageURL", "MarksCorrect", "MarksNegative"]];
        paper.sections.forEach(sec => {
            (sec.questions || []).forEach(q => {
                const opts = q.options || [];
                const ans = q.answer || (q.answerHash ? deobfuscate(q.answerHash) : '');
                rows.push([
                    sec.name || "",
                    q.type || "MCQ",
                    q.section || "Section A",
                    q.content || "",
                    opts[0] || "",
                    opts[1] || "",
                    opts[2] || "",
                    opts[3] || "",
                    ans,
                    q.timeLimitSec || 120,
                    q.imageUrl || q.image || "",
                    typeof q.marksCorrect === 'number' ? q.marksCorrect : (paper.marksCorrect ?? 4),
                    typeof q.marksNegative === 'number' ? q.marksNegative : (paper.marksNegative ?? -1)
                ]);
            });
        });
        if (typeof XLSX === 'undefined') {
            alert("Excel export library not loaded.");
            return;
        }
        const ws = XLSX.utils.aoa_to_sheet(rows);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, "Questions");
        XLSX.writeFile(wb, `paper_${paper.id}_questions.xlsx`);
    }

    // 11. SECURITY VIOLATIONS & SETTINGS
    async function renderAdminViolations() {
        const tbody = document.getElementById('admin-violations-tbody');
        if (!tbody) return;

        const vios = await FirebaseService.getViolations();
        const query = (document.getElementById('admin-vio-search')?.value || '').trim().toLowerCase();
        const filtered = query ? vios.filter(v =>
            String(v.candidateId || '').toLowerCase().includes(query) ||
            String(v.paperTitle || '').toLowerCase().includes(query) ||
            String(v.violationType || '').toLowerCase().includes(query)
        ) : vios;

        if (filtered.length === 0) {
            tbody.innerHTML = `<tr><td colspan="5" class="text-center py-6 text-slate-500 text-xs">${vios.length === 0 ? 'No proctoring violations recorded. Clean session record!' : 'No violations match your filter.'}</td></tr>`;
            return;
        }

        tbody.innerHTML = filtered.map(v => {
            const dateStr = v.timestamp ? new Date(v.timestamp).toLocaleString() : 'N/A';
            return `
            <tr>
                <td class="text-slate-400 text-xs">${dateStr}</td>
                <td class="font-bold text-white">${escapeHtml(v.candidateId || 'Candidate')}</td>
                <td class="text-slate-300 text-xs">${escapeHtml(v.paperTitle || ('Paper ' + v.paperId))}</td>
                <td class="text-amber-400 font-bold text-xs"><i class="fas fa-exclamation-circle mr-1"></i> ${escapeHtml(v.violationType || 'Focus Lost')}</td>
                <td><span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-red-500/15 text-red-400 border border-red-500/30">Warning ${v.warningCount || 1}/3</span></td>
            </tr>`;
        }).join('');
    }

    async function clearViolationsLog() {
        if (!confirm("Clear ALL security incident logs from Firestore?")) return;
        await FirebaseService.clearViolations();
        await renderAdminViolations();
    }

    function renderSettingsPaperToggleList({ containerId, prop, trueLabel, falseLabel, trueClass, falseClass, trueIcon, falseIcon, onAfterToggle }) {
        const container = document.getElementById(containerId);
        if (!container) return;
        const order = getPaperOrder();
        if (order.length === 0) {
            container.innerHTML = '<div class="text-slate-500 italic py-2">No exam papers created yet.</div>';
            return;
        }
        container.innerHTML = order.map(pid => {
            const p = getPaperById(pid);
            if (!p) return '';
            const enabled = p[prop] !== false;
            return `
            <div class="flex items-center justify-between gap-3 p-2.5 rounded-xl bg-slate-900/70 border border-slate-800">
                <div class="min-w-0">
                    <span class="font-mono text-[11px] text-slate-400 mr-2">Paper ${pid}</span>
                    <span class="font-bold text-slate-200 truncate">${escapeHtml(p.title || ('Brisance Exam ' + pid))}</span>
                </div>
                <button type="button" class="btn-settings-flag-toggle px-3 py-1 rounded-lg text-[11px] font-bold border transition ${enabled ? trueClass : falseClass}" data-pid="${pid}">
                    <i class="fas ${enabled ? trueIcon : falseIcon} mr-1"></i>${enabled ? trueLabel : falseLabel}
                </button>
            </div>`;
        }).join('');

        container.querySelectorAll('.btn-settings-flag-toggle').forEach(btn => {
            btn.onclick = async () => {
                const pid = parseInt(btn.getAttribute('data-pid'), 10);
                const p = getPaperById(pid);
                if (!p) return;
                p[prop] = !(p[prop] !== false);
                await FirebaseService.savePaper(p);
                if (ADMIN_STATE.activePaperData && String(ADMIN_STATE.activePaperData.id) === String(pid)) {
                    ADMIN_STATE.activePaperData = p;
                    updatePaperRetestTag();
                    updatePaperResultTag();
                }
                if (onAfterToggle) onAfterToggle();
            };
        });
    }

    function renderAdminSettingsRetestList() {
        renderSettingsPaperToggleList({
            containerId: 'admin-settings-retest-list',
            prop: 'allowRetest',
            trueLabel: 'Retest Enabled',
            falseLabel: 'Retest Disabled',
            trueClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30 hover:bg-emerald-500/25',
            falseClass: 'bg-red-500/15 text-red-300 border-red-500/30 hover:bg-red-500/25',
            trueIcon: 'fa-check-circle',
            falseIcon: 'fa-ban',
            onAfterToggle: renderAdminSettingsRetestList
        });
    }

    function renderAdminSettingsResultList() {
        renderSettingsPaperToggleList({
            containerId: 'admin-settings-result-list',
            prop: 'showResult',
            trueLabel: 'Show Immediate',
            falseLabel: 'Hidden (Admin Only)',
            trueClass: 'bg-blue-500/15 text-blue-300 border-blue-500/30 hover:bg-blue-500/25',
            falseClass: 'bg-amber-500/15 text-amber-300 border-amber-500/30 hover:bg-amber-500/25',
            trueIcon: 'fa-eye',
            falseIcon: 'fa-eye-slash',
            onAfterToggle: renderAdminSettingsResultList
        });
    }

    function renderAdminSettingsSubmitLockList() {
        const container = document.getElementById('admin-settings-submit-lock-list');
        if (!container) return;
        const order = getPaperOrder();
        if (order.length === 0) {
            container.innerHTML = '<div class="text-slate-500 italic py-2">No exam papers created yet.</div>';
            return;
        }
        container.innerHTML = order.map(pid => {
            const p = getPaperById(pid);
            if (!p) return '';
            const mins = getPaperSubmitLockMinutes(p);
            const isLocked = mins > 0;
            return `
            <div class="flex items-center justify-between gap-3 p-2.5 rounded-xl bg-slate-900/70 border border-slate-800 flex-wrap">
                <div class="min-w-0">
                    <span class="font-mono text-[11px] text-slate-400 mr-2">Paper ${pid}</span>
                    <span class="font-bold text-slate-200 truncate">${escapeHtml(p.title || ('Brisance Exam ' + pid))}</span>
                </div>
                <div class="flex items-center gap-2">
                    <span class="px-2.5 py-1 rounded-lg text-[11px] font-bold border ${isLocked ? 'bg-amber-500/15 text-amber-300 border-amber-500/30' : 'bg-slate-800 text-slate-400 border-slate-700'}">
                        <i class="fas ${isLocked ? 'fa-lock' : 'fa-lock-open'} mr-1"></i>${isLocked ? `Locked ${mins} min` : 'Anytime'}
                    </span>
                    <button type="button" class="btn-settings-submit-lock-set px-2.5 py-1 rounded-lg text-[11px] font-bold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition" data-pid="${pid}">
                        Set Time
                    </button>
                    ${isLocked ? `<button type="button" class="btn-settings-submit-lock-clear px-2.5 py-1 rounded-lg text-[11px] font-bold bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 border border-emerald-500/30 transition" data-pid="${pid}">Unlock</button>` : ''}
                </div>
            </div>`;
        }).join('');

        const saveMinutes = async (pid, mins) => {
            const p = getPaperById(pid);
            if (!p) return;
            p.submitLockMinutes = mins;
            await FirebaseService.savePaper(p);
            if (ADMIN_STATE.activePaperData && String(ADMIN_STATE.activePaperData.id) === String(pid)) {
                ADMIN_STATE.activePaperData = p;
                updatePaperSubmitLockTag();
            }
            renderAdminSettingsSubmitLockList();
        };

        container.querySelectorAll('.btn-settings-submit-lock-set').forEach(btn => {
            btn.onclick = async () => {
                const pid = parseInt(btn.getAttribute('data-pid'), 10);
                const p = getPaperById(pid);
                if (!p) return;
                const current = getPaperSubmitLockMinutes(p);
                const input = prompt(`Disable final submit on Paper ${pid} for how many minutes? (0 = anytime)`, String(current));
                if (input === null) return;
                const parsed = parseInt(input.trim(), 10);
                if (isNaN(parsed) || parsed < 0 || parsed > 360) {
                    alert("Please enter a valid number between 0 and 360.");
                    return;
                }
                await saveMinutes(pid, parsed);
            };
        });

        container.querySelectorAll('.btn-settings-submit-lock-clear').forEach(btn => {
            btn.onclick = async () => {
                const pid = parseInt(btn.getAttribute('data-pid'), 10);
                await saveMinutes(pid, 0);
            };
        });
    }

    async function renderAdminSettings() {
        const cfg = FirebaseService.getConfig();
        document.getElementById('fb-cfg-project').value = cfg.projectId || '';
        document.getElementById('fb-cfg-key').value = cfg.apiKey || '';
        document.getElementById('fb-cfg-auth').value = cfg.authDomain || '';
        document.getElementById('fb-cfg-bucket').value = cfg.storageBucket || '';
        document.getElementById('fb-cfg-sender').value = cfg.messagingSenderId || '';
        document.getElementById('fb-cfg-app').value = cfg.appId || '';
        updateFirebaseStatusBadges();
        try { await syncPapersFromFirebase(); } catch(e) { console.warn(e); }
        renderAdminSettingsRetestList();
        renderAdminSettingsResultList();
        renderAdminSettingsSubmitLockList();
    }

    async function saveFirebaseConfigForm(e) {
        e.preventDefault();
        const newCfg = {
            projectId: document.getElementById('fb-cfg-project').value.trim(),
            apiKey: document.getElementById('fb-cfg-key').value.trim(),
            authDomain: document.getElementById('fb-cfg-auth').value.trim(),
            storageBucket: document.getElementById('fb-cfg-bucket').value.trim(),
            messagingSenderId: document.getElementById('fb-cfg-sender').value.trim(),
            appId: document.getElementById('fb-cfg-app').value.trim()
        };

        const res = await FirebaseService.saveConfig(newCfg);
        updateFirebaseStatusBadges();
        if (res.success) {
            try { await syncPapersFromFirebase(); } catch(err) {}
            renderAdminSettingsRetestList();
            renderAdminSettingsResultList();
            renderAdminSettingsSubmitLockList();
        }
        alert(res.message);
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', bootstrapAdmin);
    } else {
        bootstrapAdmin();
    }
})();
