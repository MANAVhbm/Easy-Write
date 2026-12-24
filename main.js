feather.replace();

        const API_BASE_URL = window.EASYWRITE_API_URL || 'http://127.0.0.1:5000';

        // --- THEME ENGINE ---
        const themeToggleBtn = document.getElementById('themeToggleBtn');
        const defaultColorSwatch = document.getElementById('defaultColorSwatch');
        let isDarkMode = false;

        themeToggleBtn.addEventListener('click', () => {
            isDarkMode = !isDarkMode;
            if (isDarkMode) {
                document.documentElement.setAttribute('data-theme', 'dark');
                themeToggleBtn.innerHTML = '<i data-feather="sun"></i>';
                if (penColor === '#1e1e1e') penColor = '#ececf1';
                if (currentColor === '#1e1e1e') currentColor = '#ececf1';
                defaultColorSwatch.style.background = '#ececf1';
                defaultColorSwatch.setAttribute('data-color', '#ececf1');
            } else {
                document.documentElement.removeAttribute('data-theme');
                themeToggleBtn.innerHTML = '<i data-feather="moon"></i>';
                if (penColor === '#ececf1') penColor = '#1e1e1e';
                if (currentColor === '#ececf1') currentColor = '#1e1e1e';
                defaultColorSwatch.style.background = '#1e1e1e';
                defaultColorSwatch.setAttribute('data-color', '#1e1e1e');
            }

            document.querySelectorAll('.color-swatch').forEach(s => {
                s.classList.toggle('active', s.getAttribute('data-color') === currentColor);
            });

            feather.replace();
            saveWorkspace();
            redrawCanvas();
        });

        // --- CORE LOGIC ---
        const canvasContainer = document.getElementById('canvas-area');
        const canvas = document.getElementById('canvas');
        const ctx = canvas.getContext('2d');

        const tools = {
            hand: document.getElementById('handBtn'), select: document.getElementById('selectBtn'),
            lasso: document.getElementById('lassoBtn'),
            rect: document.getElementById('rectBtn'), circle: document.getElementById('circleBtn'), line: document.getElementById('lineBtn'),
            diamond: document.getElementById('diamondBtn'), arrow: document.getElementById('arrowBtn'),
            pen: document.getElementById('penBtn'), highlighter: document.getElementById('highlighterBtn'), pointer: document.getElementById('pointerBtn'),
            eraser: document.getElementById('eraserBtn'), text: document.getElementById('textBtn')
        };
        let lassoPoints = [];
        let laserPoints = [];

        // Laser Pointer Decay Timer (60fps)
        setInterval(() => {
            if (isDrawing && currentTool === 'pointer' && laserPoints.length > 0) {
                laserPoints[laserPoints.length - 1].time = Date.now();
            }

            if (laserPoints.length > 0) {
                const now = Date.now();
                laserPoints = laserPoints.filter(p => now - p.time < 800);
                redrawCanvas();
            }
        }, 16);

        const textInput = document.getElementById('text-input');
        let textWorldPos = { x: 0, y: 0 };

        function saveText() {
            if (textInput.style.display === 'block') {
                const textContent = textInput.innerText.trim();
                if (textContent) {
                    const sizes = { 2: 16, 4: 20, 7: 28, 12: 40, 20: 64 };
                    history.push({
                        type: 'text', text: textContent, color: currentColor, font: currentFont,
                        size: sizes[currentWidth] || 24, x: textWorldPos.x, y: textWorldPos.y
                    });
                    redoStack = [];
                    undoBtn.disabled = false;
                    saveWorkspace();
                    redrawCanvas();
                }
                textInput.style.display = 'none';
                textInput.innerHTML = '';
            }
        }

        textInput.addEventListener('blur', saveText);
        textInput.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') saveText();
            if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); saveText(); }
        });

        // --- IMAGE TOOL LOGIC ---
        const imageUpload = document.getElementById('imageUpload');

        document.getElementById('imageBtn').addEventListener('click', () => {
            imageUpload.click();
        });

        imageUpload.addEventListener('change', (e) => {
            const file = e.target.files[0];
            if (!file) return;

            const reader = new FileReader();
            reader.onload = function(event) {
                const img = new Image();
                img.onload = function() {
                    const maxSize = 600;
                    let w = img.width; let h = img.height;
                    if (w > maxSize || h > maxSize) {
                        const ratio = Math.min(maxSize / w, maxSize / h);
                        w *= ratio; h *= ratio;
                    }

                    const centerX = -cameraOffset.x / cameraZoom + (canvas.clientWidth / 2 / cameraZoom) - (w / 2);
                    const centerY = -cameraOffset.y / cameraZoom + (canvas.clientHeight / 2 / cameraZoom) - (h / 2);

                    history.push({
                        type: 'image', img: img,
                        src: event.target.result,
                        x: centerX, y: centerY, w: w, h: h
                    });
                    redoStack = [];
                    undoBtn.disabled = false;
                    saveWorkspace();
                    redrawCanvas();
                };
                img.src = event.target.result;
            };
            reader.readAsDataURL(file);
            e.target.value = '';
        });

        const undoBtn = document.getElementById('undoBtn');
        const redoBtn = document.getElementById('redoBtn');
        const outputDiv = document.getElementById('output');
        const resultsPanel = document.getElementById('results-panel');
        const zoomText = document.getElementById('zoomText');

        let bgMode = 'ruled';
        let isLocked = false;
        let currentTool = 'pen';
        let currentColor = '#1e1e1e';
        let penColor = '#1e1e1e';
        let highlighterColor = '#f08c00';
        let currentWidth = 4;
        let lastRecognizedText = "";

        // Multi-Page State
        let pages = [];
        let currentPageId = null;

        let history = [];
        const spatialIndex = new SpatialIndex();
        function rebuildSpatialIndex() {
            spatialIndex.rebuild(history, getActionBounds);
        }

        let redoStack = [];
        let currentAction = null;
        let minX = Infinity, minY = Infinity, maxX = 0, maxY = 0;

        function generateId() { return Date.now().toString(36) + Math.random().toString(36).substr(2); }

        function switchPage(pageId) {
            if (currentPageId) {
                const activePage = pages.find(p => p.id === currentPageId);
                if (activePage) {
                    activePage.history = [...history];
                    activePage.bgMode = bgMode;
                    activePage.cameraOffset = { ...cameraOffset };
                    activePage.cameraZoom = cameraZoom;
                }
            }

            currentPageId = pageId;
            const newPage = pages.find(p => p.id === currentPageId);
            if (newPage) {
                history = [...newPage.history];
                bgMode = newPage.bgMode || 'ruled';
                cameraOffset = newPage.cameraOffset || { x: 0, y: 0 };
                cameraZoom = newPage.cameraZoom || 1;

                redoStack = [];
                undoBtn.disabled = history.length === 0;
                redoBtn.disabled = true;

                const btn = document.getElementById('bgToggleBtn');
                if (bgMode === 'grid') btn.innerHTML = '<i data-feather="grid"></i>';
                if (bgMode === 'ruled') btn.innerHTML = '<i data-feather="align-justify"></i>';
                if (bgMode === 'none') btn.innerHTML = '<i data-feather="square"></i>';
                feather.replace();

                saveWorkspace();
                renderSidebar();
                redrawCanvas();
            }
        }

        function createNewPage() {
            const newId = generateId();
            pages.push({
                id: newId, title: `Lecture ${pages.length + 1}`,
                history: [], bgMode: 'ruled', cameraOffset: { x: 0, y: 0 }, cameraZoom: 1
            });
            switchPage(newId);
            document.getElementById('sidebar').classList.add('open');
        }

        function renderSidebar() {
            const list = document.getElementById('pageList');
            list.innerHTML = '';
            pages.forEach((page) => {
                const item = document.createElement('div');
                item.className = `page-item ${page.id === currentPageId ? 'active' : ''}`;
                item.innerHTML = `
                    <i data-feather="file-text" style="width:16px;"></i> 
                    <span ${page.id === currentPageId ? 'contenteditable="true"' : ''} class="page-title-edit" data-id="${page.id}" spellcheck="false">${page.title}</span>
                `;

                item.addEventListener('click', (e) => {
                    if (e.target.tagName !== 'SPAN') switchPage(page.id);
                });
                list.appendChild(item);
            });
            feather.replace();

            document.querySelectorAll('.page-title-edit').forEach(span => {
                span.addEventListener('blur', (e) => {
                    const id = e.target.getAttribute('data-id');
                    const p = pages.find(page => page.id === id);
                    if (p) {
                        p.title = e.target.innerText.trim() || 'Untitled';
                        saveWorkspace();
                    }
                });
                span.addEventListener('keydown', (e) => {
                    if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); }
                });
            });
        }

        let cameraOffset = { x: 0, y: 0 };
        let cameraZoom = 1;

        function getEventLocation(e) {
            const rect = canvas.getBoundingClientRect();
            return { x: ((e.clientX - rect.left) - cameraOffset.x) / cameraZoom, y: ((e.clientY - rect.top) - cameraOffset.y) / cameraZoom };
        }

        let isDragging = false;
        let dragStart = { x: 0, y: 0 };
        let spacePressed = false;

        let isDraggingObject = false;
        let isResizingObject = false;
        let resizeHandle = '';
        let selectedAction = null;
        let activeSelection = null;
        let dragOffset = { x: 0, y: 0 };

        function adjustZoom(zoomAmount, zoomPointX, zoomPointY) {
            if (isDragging) return;
            const worldX = (zoomPointX - cameraOffset.x) / cameraZoom;
            const worldY = (zoomPointY - cameraOffset.y) / cameraZoom;

            cameraZoom += zoomAmount;
            cameraZoom = Math.min(Math.max(0.1, cameraZoom), 5);

            cameraOffset.x = zoomPointX - (worldX * cameraZoom);
            cameraOffset.y = zoomPointY - (worldY * cameraZoom);
            redrawCanvas();
        }

        canvas.addEventListener('wheel', (e) => {
            e.preventDefault();
            if (e.ctrlKey) {
                const rect = canvas.getBoundingClientRect();
                adjustZoom(e.deltaY * -0.01, e.clientX - rect.left, e.clientY - rect.top);
            } else {
                cameraOffset.x -= e.deltaX; cameraOffset.y -= e.deltaY; redrawCanvas();
            }
        }, { passive: false });

        document.getElementById('zoomInBtn').addEventListener('click', () => adjustZoom(0.1, canvas.clientWidth / 2, canvas.clientHeight / 2));
        document.getElementById('zoomOutBtn').addEventListener('click', () => adjustZoom(-0.1, canvas.clientWidth / 2, canvas.clientHeight / 2));

        let isDrawing = false;
        let autoRunTimer;

        canvas.addEventListener('pointerdown', () => {
            document.getElementById('properties-panel').classList.remove('active');
        });

        // 1. UNIVERSAL BOUNDING BOX CALCULATOR
        function getActionBounds(action) {
            if (!action) return null;
            if (action.type === 'group') return { x: action.x, y: action.y, w: action.w, h: action.h };
            if (action.type === 'image') return { x: action.x, y: action.y, w: action.w, h: action.h };
            if (action.type === 'ocr_text') return { x: action.box.x, y: action.box.y, w: action.box.w, h: action.box.h };

            if (action.type === 'text') {
                ctx.save();
                ctx.font = `normal ${action.size}px ${action.font || "system-ui, sans-serif"}`;
                const lines = action.text.split('\n');
                let maxW = 10;
                for (let l of lines) {
                    const metrics = ctx.measureText(l);
                    if (metrics.width > maxW) maxW = metrics.width;
                }
                ctx.restore();
                return { x: action.x, y: action.y, w: maxW, h: lines.length * (action.size * 1.2) };
            }

            if (action.type === 'shape') {
                return {
                    x: Math.min(action.startX, action.endX), y: Math.min(action.startY, action.endY),
                    w: Math.max(10, Math.abs(action.endX - action.startX)), h: Math.max(10, Math.abs(action.endY - action.startY))
                };
            }

            if (action.type === 'stroke') {
                if (!action.points || action.points.length === 0) return null;
                let sMinX = Infinity, sMinY = Infinity, sMaxX = -Infinity, sMaxY = -Infinity;
                for (let p of action.points) {
                    if (p.x < sMinX) sMinX = p.x; if (p.y < sMinY) sMinY = p.y;
                    if (p.x > sMaxX) sMaxX = p.x; if (p.y > sMaxY) sMaxY = p.y;
                }
                return { x: sMinX, y: sMinY, w: Math.max(10, sMaxX - sMinX), h: Math.max(10, sMaxY - sMinY) };
            }
            return null;
        }

        // 2. RAY-CASTING: Detects if an object is inside your Lasso loop
        function isPointInPolygon(point, vs) {
            let x = point.x, y = point.y; let inside = false;
            for (let i = 0, j = vs.length - 1; i < vs.length; j = i++) {
                let xi = vs[i].x, yi = vs[i].y; let xj = vs[j].x, yj = vs[j].y;
                let intersect = ((yi > y) != (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi);
                if (intersect) inside = !inside;
            }
            return inside;
        }

        // 3. QUADTREE-ACCELERATED STROKE ERASER
        function eraseAt(loc) {
            const sizes = { 2: 10, 4: 15, 7: 30, 12: 50, 20: 80 };
            const eraserRadius = (sizes[currentWidth] || 20) / cameraZoom;

            const queryBox = {
                x: loc.x - eraserRadius,
                y: loc.y - eraserRadius,
                w: eraserRadius * 2,
                h: eraserRadius * 2,
            };

            const candidates = spatialIndex.queryOrdered(queryBox).reverse();
            let erasedTargets = [];

            for (const { action, z } of candidates) {
                if (action.type === 'erase_record') continue;

                let hit = false;
                if (action.type === 'stroke') {
                    for (const p of action.points) {
                        if (Math.hypot(p.x - loc.x, p.y - loc.y) <= eraserRadius + (Number(action.width) / 2)) {
                            hit = true;
                            break;
                        }
                    }
                } else {
                    hit = true;
                }

                if (hit) {
                    const idx = history[z] === action ? z : history.indexOf(action);
                    if (idx !== -1) {
                        const removedItem = history.splice(idx, 1)[0];
                        erasedTargets.push({ item: removedItem, originalIndex: idx });
                    }
                }
            }

            if (erasedTargets.length > 0) {
                history.push({ type: 'erase_record', targets: erasedTargets });
                redoStack = [];
                document.getElementById('undoBtn').disabled = false;
                document.getElementById('redoBtn').disabled = true;
                saveWorkspace();
                redrawCanvas();
            }
        }

        function startPosition(e) {
            const sidebar = document.getElementById('sidebar');
            if (sidebar.classList.contains('open')) {
                sidebar.classList.remove('open');
                return;
            }

            if (e.target === textInput) return;
            saveText();

            if (currentTool === 'hand' || spacePressed || e.button === 1) {
                isDragging = true;
                dragStart = { x: e.clientX - cameraOffset.x, y: e.clientY - cameraOffset.y };
                canvas.style.cursor = 'grabbing';
                return;
            }

            if (currentTool === 'lasso' && e.button === 0) {
                isDrawing = true;
                lassoPoints = [getEventLocation(e)];
                return;
            }

            if (currentTool === 'pointer' && e.button === 0) {
                isDrawing = true; const loc = getEventLocation(e);
                laserPoints.push({ x: loc.x, y: loc.y, time: Date.now() });
                redrawCanvas(); return;
            }

            if (currentTool === 'eraser' && e.button === 0) {
                if (eraserMode === 'stroke') {
                    isDrawing = true;
                    eraseAt(getEventLocation(e));
                    return;
                }
            }

            if (currentTool === 'select' && e.button === 0) {
                const loc = getEventLocation(e);
                selectedAction = null; isResizingObject = false; resizeHandle = '';

                if (activeSelection && !['stroke', 'group'].includes(activeSelection.type)) {
                    let b = getActionBounds(activeSelection);
                    if (b) {
                        const hs = 16 / cameraZoom;
                        const handles = [
                            { id: 'tl', x: b.x, y: b.y }, { id: 'tc', x: b.x + b.w / 2, y: b.y },
                            { id: 'tr', x: b.x + b.w, y: b.y }, { id: 'rc', x: b.x + b.w, y: b.y + b.h / 2 },
                            { id: 'br', x: b.x + b.w, y: b.y + b.h }, { id: 'bc', x: b.x + b.w / 2, y: b.y + b.h },
                            { id: 'bl', x: b.x, y: b.y + b.h }, { id: 'lc', x: b.x, y: b.y + b.h / 2 }
                        ];
                        for (let h of handles) {
                            if (loc.x >= h.x - hs && loc.x <= h.x + hs && loc.y >= h.y - hs && loc.y <= h.y + hs) {
                                selectedAction = activeSelection; isResizingObject = true; resizeHandle = h.id; break;
                            }
                        }
                    }
                }

                if (!isResizingObject) {
                    if (activeSelection && activeSelection.type === 'group') {
                        let b = getActionBounds(activeSelection);
                        if (b && loc.x >= b.x && loc.x <= b.x + b.w && loc.y >= b.y && loc.y <= b.y + b.h) selectedAction = activeSelection;
                    }
                    if (!selectedAction) {
                        for (let i = history.length - 1; i >= 0; i--) {
                            let action = history[i];
                            let b = getActionBounds(action);
                            if (b && loc.x >= b.x && loc.x <= b.x + b.w && loc.y >= b.y && loc.y <= b.y + b.h) { selectedAction = action; break; }
                        }
                    }
                }

                activeSelection = selectedAction; redrawCanvas();

                if (selectedAction) {
                    if (isResizingObject) {
                        const cursors = { tl: 'nwse-resize', br: 'nwse-resize', tr: 'nesw-resize', bl: 'nesw-resize', tc: 'ns-resize', bc: 'ns-resize', lc: 'ew-resize', rc: 'ew-resize' };
                        canvas.style.cursor = cursors[resizeHandle] || 'pointer';
                    } else {
                        isDraggingObject = true;
                        let b = getActionBounds(selectedAction);
                        dragOffset = { x: loc.x - b.x, y: loc.y - b.y };
                        canvas.style.cursor = 'grabbing';
                    }
                } else { canvas.style.cursor = 'default'; }
                return;
            }

            if (currentTool === 'text') {
                e.preventDefault();
                const loc = getEventLocation(e); textWorldPos = { x: loc.x, y: loc.y };
                const rect = canvasContainer.getBoundingClientRect();
                textInput.style.left = `${e.clientX - rect.left}px`; textInput.style.top = `${e.clientY - rect.top}px`;
                const sizes = { 2: 16, 4: 20, 7: 28, 12: 40, 20: 64 };
                textInput.style.fontSize = `${(sizes[currentWidth] || 24) * cameraZoom}px`;
                textInput.style.fontFamily = currentFont;
                textInput.style.fontWeight = "300";

                let renderColor = currentColor; if (renderColor === '#1e1e1e' && isDarkMode) renderColor = '#ececf1';
                textInput.style.color = renderColor;
                textInput.style.display = 'block';
                setTimeout(() => textInput.focus(), 10);
                return;
            }

            if (e.button === 0) {
                const loc = getEventLocation(e);

                // SPATIAL-TEMPORAL GAP ANALYZER
                if (isAutoOcrEnabled && minX !== Infinity && currentTool === 'pen') {
                    const safePadding = 50 / cameraZoom;
                    const isInsideX = loc.x >= (minX - safePadding) && loc.x <= (maxX + safePadding);
                    const isInsideY = loc.y >= (minY - safePadding) && loc.y <= (maxY + safePadding);

                    if (!isInsideX || !isInsideY) {
                        clearTimeout(autoRunTimer);
                        processWord();
                    }
                }

                isDrawing = true; clearTimeout(autoRunTimer);

                if (['rect', 'circle', 'line', 'diamond', 'arrow'].includes(currentTool)) {
                    currentAction = { type: 'shape', shapeType: currentTool, color: currentColor, width: currentWidth, startX: loc.x, startY: loc.y, endX: loc.x, endY: loc.y };
                } else {
                    let w = currentWidth;
                    if (currentTool === 'highlighter' || currentTool === 'eraser') w = currentWidth * 4;
                    let p = e.pressure !== undefined ? e.pressure : 0.5; if (p === 0) p = 0.5;

                    currentAction = { type: 'stroke', tool: currentTool, color: currentColor, width: w, points: [{ x: loc.x, y: loc.y, p: p }] };
                }

                if (currentTool === 'pen') {
                    if (loc.x < minX) minX = loc.x; if (loc.y < minY) minY = loc.y; if (loc.x > maxX) maxX = loc.x; if (loc.y > maxY) maxY = loc.y;
                }
                draw(e);
            }
        }

        function draw(e) {
            if (currentTool === 'lasso' && isDrawing) {
                lassoPoints.push(getEventLocation(e)); redrawCanvas(); return;
            }

            if (currentTool === 'pointer' && isDrawing) {
                const loc = getEventLocation(e);
                if (laserPoints.length > 0) {
                    const last = laserPoints[laserPoints.length - 1];
                    const dist = Math.hypot(loc.x - last.x, loc.y - last.y);
                    if (dist > 2 / cameraZoom) {
                        laserPoints.push({ x: loc.x, y: loc.y, time: Date.now() });
                    } else {
                        last.x = loc.x; last.y = loc.y; last.time = Date.now();
                    }
                } else {
                    laserPoints.push({ x: loc.x, y: loc.y, time: Date.now() });
                }
                redrawCanvas(); return;
            }

            if (currentTool === 'eraser' && isDrawing) {
                if (eraserMode === 'stroke') {
                    eraseAt(getEventLocation(e));
                    return;
                }
            }

            if (!isDragging && !isDrawing && !isDraggingObject && !isResizingObject && currentTool === 'select') {
                const loc = getEventLocation(e); let hoveringHandle = false;
                if (activeSelection && !['stroke', 'group'].includes(activeSelection.type)) {
                    let b = getActionBounds(activeSelection);
                    if (b) {
                        const hs = 16 / cameraZoom;
                        const handles = [
                            { id: 'tl', x: b.x, y: b.y }, { id: 'tc', x: b.x + b.w / 2, y: b.y },
                            { id: 'tr', x: b.x + b.w, y: b.y }, { id: 'rc', x: b.x + b.w, y: b.y + b.h / 2 },
                            { id: 'br', x: b.x + b.w, y: b.y + b.h }, { id: 'bc', x: b.x + b.w / 2, y: b.y + b.h },
                            { id: 'bl', x: b.x, y: b.y + b.h }, { id: 'lc', x: b.x, y: b.y + b.h / 2 }
                        ];
                        for (let h of handles) {
                            if (loc.x >= h.x - hs && loc.x <= h.x + hs && loc.y >= h.y - hs && loc.y <= h.y + hs) {
                                canvas.style.cursor = { tl: 'nwse-resize', br: 'nwse-resize', tr: 'nesw-resize', bl: 'nesw-resize', tc: 'ns-resize', bc: 'ns-resize', lc: 'ew-resize', rc: 'ew-resize' }[h.id];
                                hoveringHandle = true; break;
                            }
                        }
                    }
                }
                if (!hoveringHandle) {
                    let hoveringBody = false;
                    if (activeSelection && activeSelection.type === 'group') {
                        let b = getActionBounds(activeSelection);
                        if (b && loc.x >= b.x && loc.x <= b.x + b.w && loc.y >= b.y && loc.y <= b.y + b.h) hoveringBody = true;
                    }
                    if (!hoveringBody) {
                        for (let i = history.length - 1; i >= 0; i--) {
                            let b = getActionBounds(history[i]);
                            if (b && loc.x >= b.x && loc.x <= b.x + b.w && loc.y >= b.y && loc.y <= b.y + b.h) { hoveringBody = true; break; }
                        }
                    }
                    canvas.style.cursor = hoveringBody ? 'move' : 'default';
                }
                return;
            }

            if (selectedAction) {
                const loc = getEventLocation(e); let b = getActionBounds(selectedAction);
                if (isResizingObject && b) {
                    let ratio = (selectedAction.type === 'image') ? selectedAction.img.width / selectedAction.img.height : b.w / b.h;
                    const rightX = b.x + b.w; const bottomY = b.y + b.h;
                    let newW = b.w; let newH = b.h; let newX = b.x; let newY = b.y;

                    if (resizeHandle === 'br') { newW = loc.x - newX; newH = selectedAction.type === 'image' ? newW / ratio : loc.y - newY; }
                    else if (resizeHandle === 'tr') { newW = loc.x - newX; newH = selectedAction.type === 'image' ? newW / ratio : bottomY - loc.y; newY = bottomY - newH; }
                    else if (resizeHandle === 'bl') { newW = rightX - loc.x; newH = selectedAction.type === 'image' ? newW / ratio : loc.y - newY; newX = loc.x; }
                    else if (resizeHandle === 'tl') { newW = rightX - loc.x; newH = selectedAction.type === 'image' ? newW / ratio : bottomY - loc.y; newX = loc.x; newY = bottomY - newH; }
                    else if (resizeHandle === 'rc') { newW = loc.x - newX; } else if (resizeHandle === 'lc') { newW = rightX - loc.x; newX = loc.x; }
                    else if (resizeHandle === 'bc') { newH = loc.y - newY; } else if (resizeHandle === 'tc') { newH = bottomY - loc.y; newY = loc.y; }

                    if (newW > 10 && newH > 10) {
                        if (selectedAction.type === 'image') {
                            selectedAction.w = newW; selectedAction.h = newH; selectedAction.x = newX; selectedAction.y = newY;
                        } else if (selectedAction.type === 'shape') {
                            if (selectedAction.startX <= selectedAction.endX) { selectedAction.startX = newX; selectedAction.endX = newX + newW; } else { selectedAction.startX = newX + newW; selectedAction.endX = newX; }
                            if (selectedAction.startY <= selectedAction.endY) { selectedAction.startY = newY; selectedAction.endY = newY + newH; } else { selectedAction.startY = newY + newH; selectedAction.endY = newY; }
                        } else if (selectedAction.type === 'ocr_text') {
                            selectedAction.box.w = newW; selectedAction.box.h = newH; selectedAction.box.x = newX; selectedAction.box.y = newY;
                        } else if (selectedAction.type === 'text') {
                            const linesCount = selectedAction.text.split('\n').length;
                            selectedAction.size = Math.max(10, newH / (linesCount * 1.2));
                            selectedAction.x = newX;
                            selectedAction.y = newY;
                        }
                    }
                    redrawCanvas(); return;
                }

                if (isDraggingObject && b) {
                    let newX = loc.x - dragOffset.x; let newY = loc.y - dragOffset.y;
                    let dx = newX - b.x; let dy = newY - b.y;

                    if (selectedAction.type === 'group') {
                        selectedAction.x += dx; selectedAction.y += dy;
                        for (let item of selectedAction.items) {
                            if (item.type === 'image') { item.x += dx; item.y += dy; }
                            else if (item.type === 'ocr_text') { item.box.x += dx; item.box.y += dy; }
                            else if (item.type === 'text') { item.x += dx; item.y += dy; }
                            else if (item.type === 'shape') { item.startX += dx; item.endX += dx; item.startY += dy; item.endY += dy; }
                            else if (item.type === 'stroke') { for (let p of item.points) { p.x += dx; p.y += dy; } }
                        }
                    } else if (selectedAction.type === 'stroke') {
                        for (let p of selectedAction.points) { p.x += dx; p.y += dy; }
                    } else if (selectedAction.type === 'image') {
                        selectedAction.x += dx; selectedAction.y += dy;
                    } else if (selectedAction.type === 'ocr_text') {
                        selectedAction.box.x += dx; selectedAction.box.y += dy;
                    } else if (selectedAction.type === 'text') {
                        selectedAction.x += dx; selectedAction.y += dy;
                    } else if (selectedAction.type === 'shape') {
                        selectedAction.startX += dx; selectedAction.endX += dx;
                        selectedAction.startY += dy; selectedAction.endY += dy;
                    }
                    redrawCanvas(); return;
                }
            }

            if (isDragging) {
                cameraOffset.x = e.clientX - dragStart.x; cameraOffset.y = e.clientY - dragStart.y; redrawCanvas(); return;
            }
            if (!isDrawing) return;
            const loc = getEventLocation(e);

            if (currentAction.type === 'shape') {
                currentAction.endX = loc.x; currentAction.endY = loc.y;
            } else {
                let p = e.pressure !== undefined ? e.pressure : 0.5; if (p === 0) p = 0.5;

                if (currentAction.points.length > 0) {
                    const lastPt = currentAction.points[currentAction.points.length - 1];
                    const dist = Math.hypot(loc.x - lastPt.x, loc.y - lastPt.y);
                    if (dist < 1.5 / cameraZoom) return;
                }

                currentAction.points.push({ x: loc.x, y: loc.y, p: p });

                if (currentTool === 'pen') {
                    if (loc.x < minX) minX = loc.x; if (loc.y < minY) minY = loc.y; if (loc.x > maxX) maxX = loc.x; if (loc.y > maxY) maxY = loc.y;
                }
            }
            redrawCanvas();
        }

        function endPosition(e) {
            if (currentTool === 'lasso' && isDrawing) {
                isDrawing = false;
                let selectedItems = [];
                for (let i = 0; i < history.length; i++) {
                    let action = history[i]; let b = getActionBounds(action);
                    if (!b) continue;

                    let cx = b.x + b.w / 2; let cy = b.y + b.h / 2;
                    if (isPointInPolygon({ x: cx, y: cy }, lassoPoints)) {
                        selectedItems.push(action);
                    } else if (action.type === 'stroke') {
                        for (let p of action.points) {
                            if (isPointInPolygon(p, lassoPoints)) { selectedItems.push(action); break; }
                        }
                    }
                }

                if (selectedItems.length > 0) {
                    let gMinX = Infinity, gMinY = Infinity, gMaxX = -Infinity, gMaxY = -Infinity;
                    for (let item of selectedItems) {
                        let b = getActionBounds(item);
                        if (b.x < gMinX) gMinX = b.x; if (b.y < gMinY) gMinY = b.y;
                        if (b.x + b.w > gMaxX) gMaxX = b.x + b.w; if (b.y + b.h > gMaxY) gMaxY = b.y + b.h;
                    }
                    activeSelection = { type: 'group', items: selectedItems, x: gMinX, y: gMinY, w: gMaxX - gMinX, h: gMaxY - gMinY };
                } else { activeSelection = null; }

                lassoPoints = []; setTool('select'); return;
            }

            if (currentTool === 'pointer' && isDrawing) {
                isDrawing = false; return;
            }

            if (isDraggingObject || isResizingObject) {
                isDraggingObject = false; isResizingObject = false; selectedAction = null;
                saveWorkspace();
                redrawCanvas();
                canvas.style.cursor = spacePressed || currentTool === 'hand' ? 'grab' : (currentTool === 'select' ? 'default' : 'crosshair');
                return;
            }
            if (isDragging) {
                isDragging = false; canvas.style.cursor = spacePressed || currentTool === 'hand' ? 'grab' : (currentTool === 'select' ? 'default' : 'crosshair'); return;
            }
            if (!isDrawing) return;
            isDrawing = false;

            if (currentAction) {
                if (currentAction.type === 'stroke') {
                    currentAction.ocrActive = isAutoOcrEnabled;
                    currentAction.isMath = isMathModeActive;
                }

                history.push(currentAction); redoStack = [];
                document.getElementById('undoBtn').disabled = false; document.getElementById('redoBtn').disabled = true;
                currentAction = null;
                saveWorkspace();
                redrawCanvas();
            }

            if (currentTool === 'pen' && isAutoOcrEnabled) {
                autoRunTimer = setTimeout(() => { processWord(); }, 1000);
            }
        }

        canvas.addEventListener('pointerdown', startPosition);
        window.addEventListener('pointermove', draw);
        window.addEventListener('pointerup', endPosition);
        window.addEventListener('pointercancel', endPosition);

        function redrawCanvas() {
            zoomText.innerText = Math.round(cameraZoom * 100) + '%';

            const scaledGrid = 32 * cameraZoom;
            if (bgMode === 'grid') {
                canvasContainer.style.backgroundImage = `radial-gradient(var(--grid-color) 1.5px, transparent 1.5px)`;
                canvasContainer.style.backgroundSize = `${scaledGrid}px ${scaledGrid}px`;
                canvasContainer.style.backgroundPosition = `${cameraOffset.x}px ${cameraOffset.y}px`;
            } else if (bgMode === 'ruled') {
                canvasContainer.style.backgroundImage = `linear-gradient(transparent calc(100% - 1.5px), var(--grid-color) calc(100% - 1.5px))`;
                canvasContainer.style.backgroundSize = `100% ${scaledGrid}px`;
                canvasContainer.style.backgroundPosition = `0px ${cameraOffset.y}px`;
            } else {
                canvasContainer.style.backgroundImage = `none`;
            }

            ctx.clearRect(0, 0, canvas.width, canvas.height);

            ctx.save();
            const dpr = window.devicePixelRatio || 1;
            ctx.scale(dpr, dpr);
            ctx.translate(cameraOffset.x, cameraOffset.y);
            ctx.scale(cameraZoom, cameraZoom);

            if (bgMode === 'ruled') {
                ctx.beginPath();
                ctx.moveTo(0, -999999);
                ctx.lineTo(0, 999999);
                ctx.lineWidth = 1.5 / cameraZoom;
                ctx.strokeStyle = isDarkMode ? 'rgba(255, 100, 100, 0.15)' : 'rgba(255, 100, 100, 0.4)';
                ctx.stroke();
            }

            const viewRect = {
                x: -cameraOffset.x / cameraZoom - 100,
                y: -cameraOffset.y / cameraZoom - 100,
                w: (canvas.clientWidth / cameraZoom) + 200,
                h: (canvas.clientHeight / cameraZoom) + 200,
            };
            const objectsToDraw = spatialIndex.queryOrdered(viewRect).map(e => e.action);
            if (currentAction) objectsToDraw.push(currentAction);

            for (let action of objectsToDraw) {
                if (action.type === 'erase_record') continue;

                ctx.globalCompositeOperation = 'source-over';

                let renderColor = action.color;
                if (renderColor === '#1e1e1e' && isDarkMode) renderColor = '#ececf1';
                if (renderColor === '#ececf1' && !isDarkMode) renderColor = '#1e1e1e';

                if (action.type === 'stroke') {
                    if (action.tool === 'eraser') {
                        ctx.globalCompositeOperation = 'destination-out';
                    } else if (action.tool === 'highlighter') {
                        ctx.globalAlpha = 0.4;
                        ctx.globalCompositeOperation = isDarkMode ? 'screen' : 'multiply';
                    }

                    ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = renderColor;

                    if (action.points.length > 2 && action.tool === 'pen') {
                        for (let i = 1; i < action.points.length - 1; i++) {
                            const p0 = action.points[i - 1];
                            const p1 = action.points[i];
                            const p2 = action.points[i + 1];

                            const midX1 = (p0.x + p1.x) / 2;
                            const midY1 = (p0.y + p1.y) / 2;
                            const midX2 = (p1.x + p2.x) / 2;
                            const midY2 = (p1.y + p2.y) / 2;

                            ctx.beginPath();
                            if (i === 1) ctx.moveTo(p0.x, p0.y);
                            else ctx.moveTo(midX1, midY1);

                            ctx.quadraticCurveTo(p1.x, p1.y, midX2, midY2);
                            const avgPress = ((p0.p || 0.5) + (p1.p || 0.5) + (p2.p || 0.5)) / 3;
                            ctx.lineWidth = action.width * (avgPress * 1.0 + 0.3);
                            ctx.stroke();
                        }

                        const last = action.points[action.points.length - 1];
                        const secondLast = action.points[action.points.length - 2];
                        ctx.beginPath();
                        ctx.moveTo((secondLast.x + last.x) / 2, (secondLast.y + last.y) / 2);
                        ctx.lineTo(last.x, last.y);
                        ctx.lineWidth = action.width * ((last.p || 0.5) * 1.5 + 0.25);
                        ctx.stroke();
                    } else if (action.points.length > 2) {
                        ctx.beginPath();
                        ctx.lineWidth = action.width;
                        ctx.moveTo(action.points[0].x, action.points[0].y);
                        for (let i = 1; i < action.points.length - 1; i++) {
                            const midX = (action.points[i].x + action.points[i + 1].x) / 2;
                            const midY = (action.points[i].y + action.points[i + 1].y) / 2;
                            ctx.quadraticCurveTo(action.points[i].x, action.points[i].y, midX, midY);
                        }
                        const last = action.points[action.points.length - 1];
                        ctx.lineTo(last.x, last.y);
                        ctx.stroke();
                    } else if (action.points.length > 0) {
                        ctx.beginPath(); ctx.lineWidth = action.width;
                        ctx.moveTo(action.points[0].x, action.points[0].y);
                        for (let i = 1; i < action.points.length; i++) ctx.lineTo(action.points[i].x, action.points[i].y);
                        ctx.stroke();
                    }

                    ctx.globalAlpha = 1.0;
                    ctx.globalCompositeOperation = 'source-over';
                } else if (action.type === 'shape') {
                    ctx.beginPath(); ctx.lineWidth = action.width; ctx.strokeStyle = renderColor; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
                    if (action.shapeType === 'rect') {
                        ctx.strokeRect(action.startX, action.startY, action.endX - action.startX, action.endY - action.startY);
                    } else if (action.shapeType === 'circle') {
                        let radiusX = Math.abs(action.endX - action.startX) / 2;
                        let radiusY = Math.abs(action.endY - action.startY) / 2;
                        let centerX = action.startX + (action.endX - action.startX) / 2;
                        let centerY = action.startY + (action.endY - action.startY) / 2;
                        ctx.ellipse(centerX, centerY, radiusX, radiusY, 0, 0, 2 * Math.PI);
                        ctx.stroke();
                    } else if (action.shapeType === 'line') {
                        ctx.moveTo(action.startX, action.startY); ctx.lineTo(action.endX, action.endY); ctx.stroke();
                    } else if (action.shapeType === 'diamond') {
                        let cx = action.startX + (action.endX - action.startX) / 2;
                        let cy = action.startY + (action.endY - action.startY) / 2;
                        ctx.moveTo(cx, action.startY); ctx.lineTo(action.endX, cy);
                        ctx.lineTo(cx, action.endY); ctx.lineTo(action.startX, cy);
                        ctx.closePath(); ctx.stroke();
                    } else if (action.shapeType === 'arrow') {
                        ctx.moveTo(action.startX, action.startY); ctx.lineTo(action.endX, action.endY);
                        let dx = action.endX - action.startX; let dy = action.endY - action.startY;
                        let lineLength = Math.sqrt(dx * dx + dy * dy); let angle = Math.atan2(dy, dx);
                        let headlen = Math.max(5, Math.min(lineLength * 0.2, 30)) + action.width;
                        ctx.moveTo(action.endX, action.endY);
                        ctx.lineTo(action.endX - headlen * Math.cos(angle - Math.PI / 7), action.endY - headlen * Math.sin(angle - Math.PI / 7));
                        ctx.moveTo(action.endX, action.endY);
                        ctx.lineTo(action.endX - headlen * Math.cos(angle + Math.PI / 7), action.endY - headlen * Math.sin(angle + Math.PI / 7));
                        ctx.stroke();
                    }
                } else if (action.type === 'text') {
                    const fontFam = action.font || "system-ui, sans-serif";
                    ctx.font = `300 ${action.size}px ${fontFam}`;
                    ctx.fillStyle = renderColor;
                    ctx.textBaseline = "top";
                    const lines = action.text.split('\n');
                    const lineHeight = action.size * 1.2;
                    lines.forEach((line, i) => { ctx.fillText(line, action.x, action.y + (i * lineHeight)); });
                } else if (action.type === 'image') {
                    ctx.globalCompositeOperation = 'source-over';
                    if (action.img && action.img.complete && action.img.naturalWidth > 0) {
                        ctx.drawImage(action.img, action.x, action.y, action.w, action.h);
                    }
                } else if (action.type === 'ocr_text') {
                    const fontSize = Math.max(14, action.box.h * 0.5);
                    const fontFam = action.font || "'Segoe Script', 'Bradley Hand', cursive";

                    ctx.font = `300 ${fontSize}px ${fontFam}`;
                    ctx.fillStyle = renderColor;
                    ctx.textBaseline = "middle";
                    ctx.fillText(action.text, action.box.x + 10, action.box.y + (action.box.h / 2));
                }

                if (currentTool === 'select' && action === activeSelection) {
                    let b = getActionBounds(action);
                    if (b) {
                        const handleSize = 8 / cameraZoom;
                        ctx.lineWidth = 2 / cameraZoom; ctx.strokeStyle = '#6965db'; ctx.setLineDash([6 / cameraZoom, 6 / cameraZoom]); ctx.strokeRect(b.x, b.y, b.w, b.h); ctx.setLineDash([]);

                        if (action.type !== 'stroke') {
                            ctx.fillStyle = '#ffffff';
                            const handles = [
                                { x: b.x, y: b.y }, { x: b.x + b.w / 2, y: b.y }, { x: b.x + b.w, y: b.y },
                                { x: b.x + b.w, y: b.y + b.h / 2 }, { x: b.x + b.w, y: b.y + b.h },
                                { x: b.x + b.w / 2, y: b.y + b.h }, { x: b.x, y: b.y + b.h }, { x: b.x, y: b.y + b.h / 2 }
                            ];
                            handles.forEach(h => { ctx.fillRect(h.x - handleSize, h.y - handleSize, handleSize * 2, handleSize * 2); ctx.strokeRect(h.x - handleSize, h.y - handleSize, handleSize * 2, handleSize * 2); });
                        }
                    }
                }
            }

            if (currentTool === 'select' && activeSelection && activeSelection.type === 'group') {
                ctx.lineWidth = 2 / cameraZoom; ctx.strokeStyle = '#6965db'; ctx.setLineDash([6 / cameraZoom, 6 / cameraZoom]);
                ctx.strokeRect(activeSelection.x, activeSelection.y, activeSelection.w, activeSelection.h);
                ctx.setLineDash([]);
            }

            if (currentTool === 'lasso' && lassoPoints.length > 0) {
                ctx.beginPath(); ctx.moveTo(lassoPoints[0].x, lassoPoints[0].y);
                for (let i = 1; i < lassoPoints.length; i++) ctx.lineTo(lassoPoints[i].x, lassoPoints[i].y);
                ctx.closePath();
                ctx.lineWidth = 2 / cameraZoom; ctx.strokeStyle = '#6965db'; ctx.setLineDash([5 / cameraZoom, 5 / cameraZoom]); ctx.stroke();
                ctx.fillStyle = 'rgba(105, 101, 219, 0.1)'; ctx.fill(); ctx.setLineDash([]);
            }

            if (laserPoints.length > 0) {
                ctx.lineCap = 'round'; ctx.lineJoin = 'round';

                if (laserPoints.length > 2) {
                    for (let i = 1; i < laserPoints.length - 1; i++) {
                        const p0 = laserPoints[i - 1];
                        const p1 = laserPoints[i];
                        const p2 = laserPoints[i + 1];

                        const age = Date.now() - p1.time;
                        const life = Math.max(0, 1 - (age / 800));
                        const width = (8 / cameraZoom) * Math.pow(life, 1.5);
                        if (width < 0.2) continue;

                        const midX1 = (p0.x + p1.x) / 2;
                        const midY1 = (p0.y + p1.y) / 2;
                        const midX2 = (p1.x + p2.x) / 2;
                        const midY2 = (p1.y + p2.y) / 2;

                        ctx.beginPath();
                        if (i === 1) ctx.moveTo(p0.x, p0.y);
                        else ctx.moveTo(midX1, midY1);

                        ctx.quadraticCurveTo(p1.x, p1.y, midX2, midY2);
                        ctx.lineWidth = width;
                        ctx.strokeStyle = '#ff3b30';
                        ctx.stroke();
                    }

                    const last = laserPoints[laserPoints.length - 1];
                    const secondLast = laserPoints[laserPoints.length - 2];
                    const age = Date.now() - last.time;
                    const life = Math.max(0, 1 - (age / 800));
                    const width = (8 / cameraZoom) * Math.pow(life, 1.5);

                    if (width >= 0.2) {
                        ctx.beginPath();
                        ctx.moveTo((secondLast.x + last.x) / 2, (secondLast.y + last.y) / 2);
                        ctx.lineTo(last.x, last.y);
                        ctx.lineWidth = width;
                        ctx.strokeStyle = '#ff3b30';
                        ctx.stroke();
                    }
                } else if (laserPoints.length === 2) {
                    const p1 = laserPoints[0]; const p2 = laserPoints[1];
                    const life = Math.max(0, 1 - ((Date.now() - p2.time) / 800));
                    const width = (8 / cameraZoom) * Math.pow(life, 1.5);

                    if (width >= 0.2) {
                        ctx.beginPath(); ctx.moveTo(p1.x, p1.y); ctx.lineTo(p2.x, p2.y);
                        ctx.lineWidth = width;
                        ctx.strokeStyle = '#ff3b30';
                        ctx.stroke();
                    }
                }

                if (isDrawing && currentTool === 'pointer') {
                    const head = laserPoints[laserPoints.length - 1];
                    ctx.shadowBlur = 15 / cameraZoom;
                    ctx.shadowColor = 'rgba(255, 59, 48, 0.8)';

                    ctx.beginPath();
                    ctx.arc(head.x, head.y, 5 / cameraZoom, 0, Math.PI * 2);
                    ctx.fillStyle = '#ff3b30';
                    ctx.fill();

                    ctx.shadowBlur = 0;
                    ctx.beginPath();
                    ctx.arc(head.x, head.y, 2.5 / cameraZoom, 0, Math.PI * 2);
                    ctx.fillStyle = '#ffffff';
                    ctx.fill();
                }
            }
            ctx.restore();
        }

        // --- UNIFIED MATH RENDERER ENGINE ---
        async function renderMathToCanvas(latexString, x, y, width, height) {
            return new Promise((resolve) => {
                try {
                    const mathHtml = katex.renderToString(latexString, {
                        displayMode: true,
                        throwOnError: false,
                        output: 'html'
                    });

                    const safeWidth = Math.max(width + 120, 300);
                    const safeHeight = Math.max(height + 120, 200);

                    const svgData = `
                        <svg xmlns="http://www.w3.org/2000/svg" width="${safeWidth}" height="${safeHeight}">
                            <foreignObject width="100%" height="100%">
                                <div xmlns="http://www.w3.org/1999/xhtml" style="width: 100%; height: 100%; display: flex; align-items: center; justify-content: center;">
                                    <style>
                                        @import url('https://cdn.jsdelivr.net/npm/katex@0.16.8/dist/katex.min.css');
                                        .katex-display, .katex {
                                            line-height: normal !important;
                                            margin: 0 !important;
                                        }
                                        .katex .mathnormal, .katex .mord, .katex .mtext {
                                            font-family: ${currentFont} !important;
                                            font-weight: 400 !important;
                                        }
                                        .katex .msupsub {
                                            transform: translateY(-0.2em);
                                            display: inline-block;
                                        }
                                    </style>
                                    <div style="font-size: 28px; color: ${currentColor};">${mathHtml}</div>
                                </div>
                            </foreignObject>
                        </svg>
                    `;

                    const url = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svgData);

                    const img = new Image();
                    img.onload = () => {
                        history.push({
                            type: 'image',
                            img: img, src: url,
                            x: x - ((safeWidth - width) / 2),
                            y: y - ((safeHeight - height) / 2),
                            w: safeWidth, h: safeHeight,
                            latex: latexString
                        });
                        saveWorkspace();
                        redrawCanvas();
                        resolve(true);
                    };
                    img.onerror = () => resolve(false);
                    img.src = url;
                } catch (error) {
                    console.warn("AI generated invalid math syntax. Ignoring stroke.");
                    resolve(false);
                }
            });
        }

        // --- NON-BLOCKING OCR PIPELINE ---
        async function processWord() {
            if (minX === Infinity) return;

            // 1. Snapshot bounding box & immediately reset globals so the user can keep writing
            const pad = 20;
            let boxW = (maxX - minX) + (pad * 2);
            let boxH = (maxY - minY) + (pad * 2);
            let boxX = minX - pad;
            let boxY = minY - pad;
            minX = Infinity; minY = Infinity; maxX = 0; maxY = 0;

            // 2. Claim only unclaimed OCR strokes so overlapping requests never collide
            const strokesToRemove = [];
            for (let i = history.length - 1; i >= 0; i--) {
                const stroke = history[i];
                if (stroke.type === 'stroke' && stroke.tool === 'pen' && stroke.ocrActive && !stroke.ocrPending) {
                    stroke.ocrPending = true;
                    strokesToRemove.push(stroke);
                } else if (strokesToRemove.length > 0) {
                    break;
                }
            }
            if (strokesToRemove.length === 0) return;

            resultsPanel.classList.add('active');
            outputDiv.innerHTML = '<span style="color: var(--text-muted); font-style: italic;">Processing with AI...</span>';

            // 3. Normalize bounding box for Vision Transformer input
            const TARGET_HEIGHT = 120;
            let scaleFactor = 1.0;

            if (boxH < 60) {
                boxY -= (60 - boxH) / 2; boxH = 60;
                if (boxW < 100) { boxX -= (100 - boxW) / 2; boxW = 100; }
            } else if (boxH > 250) {
                scaleFactor = TARGET_HEIGHT / boxH;
            }

            const tempCanvas = document.createElement('canvas');
            tempCanvas.width = Math.max(1, Math.round(boxW * scaleFactor));
            tempCanvas.height = Math.max(1, Math.round(boxH * scaleFactor));
            const tempCtx = tempCanvas.getContext('2d');

            tempCtx.fillStyle = "white";
            tempCtx.fillRect(0, 0, tempCanvas.width, tempCanvas.height);
            tempCtx.scale(scaleFactor, scaleFactor);
            tempCtx.translate(-boxX, -boxY);
            tempCtx.lineCap = "round";
            tempCtx.lineJoin = "round";

            for (const stroke of strokesToRemove) {
                tempCtx.lineWidth = Math.max(Number(stroke.width) * 2.0, 4);
                tempCtx.strokeStyle = "black";
                tempCtx.beginPath();

                if (stroke.points.length > 2) {
                    tempCtx.moveTo(stroke.points[0].x, stroke.points[0].y);
                    for (let j = 1; j < stroke.points.length - 1; j++) {
                        const midX = (stroke.points[j].x + stroke.points[j + 1].x) / 2;
                        const midY = (stroke.points[j].y + stroke.points[j + 1].y) / 2;
                        tempCtx.quadraticCurveTo(stroke.points[j].x, stroke.points[j].y, midX, midY);
                    }
                    const last = stroke.points[stroke.points.length - 1];
                    tempCtx.lineTo(last.x, last.y);
                } else if (stroke.points.length > 0) {
                    tempCtx.moveTo(stroke.points[0].x, stroke.points[0].y);
                    for (const pt of stroke.points) tempCtx.lineTo(pt.x, pt.y);
                }
                tempCtx.stroke();
            }

            const dataURL = tempCanvas.toDataURL('image/png');
            const isMathCluster = strokesToRemove[0].isMath;
            const apiEndpoint = isMathCluster
                ? `${API_BASE_URL}/recognize-math`
                : `${API_BASE_URL}/recognize-text`;

            try {
                const response = await fetch(apiEndpoint, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ image: dataURL, context: lastRecognizedText || null })
                });
                const data = await response.json();

                if (!response.ok || data.error || data.detail) {
                    const errMsg = data.error || data.detail || `HTTP ${response.status}`;
                    strokesToRemove.forEach(s => { s.ocrPending = false; });
                    outputDiv.innerHTML = `<span style="color: #e03131;">Error: ${errMsg}</span>`;
                } else {
                    const meta = [];
                    if (data.routed_to_llm) meta.push('LLM');
                    else if (data.engine) meta.push(data.engine);
                    if (data.cached) meta.push('cached');
                    if (data.latency_ms !== undefined) meta.push(`${data.latency_ms}ms`);

                    const badge = meta.length
                        ? `<div style="font-size: 11px; color: var(--text-muted); margin-top: 4px;">${meta.join(' · ')}</div>`
                        : '';

                    outputDiv.innerHTML = `<strong style="color: var(--text-main);">${data.text}</strong>${badge}`;
                    lastRecognizedText = data.text;

                    const removeSet = new Set(strokesToRemove);
                    history = history.filter(item => !removeSet.has(item));

                    if (isMathCluster && data.text) {
                        await renderMathToCanvas(data.text, boxX, boxY, boxW, boxH);
                    } else {
                        history.push({
                            type: 'ocr_text',
                            text: data.text,
                            color: currentColor,
                            font: currentFont,
                            box: { x: boxX, y: boxY, w: boxW, h: boxH }
                        });
                    }

                    saveWorkspace();
                    redrawCanvas();
                }
            } catch (err) {
                strokesToRemove.forEach(s => { s.ocrPending = false; });
                outputDiv.innerHTML = `<span style="color: #e03131;">Server Error! Is FastAPI running on port 5000?</span>`;
            }

            setTimeout(() => { resultsPanel.classList.remove('active'); }, 5000);
        }

        document.getElementById('undoBtn').addEventListener('click', () => {
            if (isLocked) return;
            if (history.length > 0) {
                let action = history.pop();

                if (action.type === 'erase_record') {
                    action.targets.sort((a, b) => a.originalIndex - b.originalIndex).forEach(t => {
                        history.splice(t.originalIndex, 0, t.item);
                    });
                }

                redoStack.push(action);
                undoBtn.disabled = history.length === 0;
                redoBtn.disabled = false;
                saveWorkspace();
                redrawCanvas();
            }
        });

        document.getElementById('redoBtn').addEventListener('click', () => {
            if (isLocked) return;
            if (redoStack.length > 0) {
                let action = redoStack.pop();

                if (action.type === 'erase_record') {
                    action.targets.sort((a, b) => b.originalIndex - a.originalIndex).forEach(t => {
                        history.splice(t.originalIndex, 1);
                    });
                }

                history.push(action);
                redoBtn.disabled = redoStack.length === 0;
                undoBtn.disabled = false;
                saveWorkspace();
                redrawCanvas();
            }
        });

        // --- AUTO-OCR TOGGLE ENGINE ---
        let isAutoOcrEnabled = false;

        document.getElementById('ocrToggleBtn').addEventListener('click', () => {
            if (isLocked) return;
            isAutoOcrEnabled = !isAutoOcrEnabled;

            const btn = document.getElementById('ocrToggleBtn');
            if (isAutoOcrEnabled) {
                btn.classList.add('active');
                btn.innerHTML = '<i data-feather="zap"></i>';
                btn.setAttribute('title', 'Auto-OCR: ON');
                minX = Infinity; minY = Infinity; maxX = 0; maxY = 0;
            } else {
                btn.classList.remove('active');
                btn.innerHTML = '<i data-feather="zap-off"></i>';
                btn.setAttribute('title', 'Auto-OCR: OFF');
                clearTimeout(autoRunTimer);
            }
            feather.replace();
        });

        // --- MATH LOCK TOGGLE ENGINE ---
        let isMathModeActive = false;

        document.getElementById('mathLockBtn').addEventListener('click', () => {
            if (isLocked) return;
            isMathModeActive = !isMathModeActive;

            const btn = document.getElementById('mathLockBtn');
            if (isMathModeActive) {
                btn.classList.add('active');
                btn.setAttribute('title', 'Math Mode: ON');

                if (minX !== Infinity) {
                    clearTimeout(autoRunTimer);
                    processWord();
                }
            } else {
                btn.classList.remove('active');
                btn.setAttribute('title', 'Math Mode: OFF');
            }
        });

        // --- MATH MODIFIER KEY (M) ---
        window.addEventListener('keydown', (e) => {
            if (e.target.tagName === 'INPUT' || e.target.isContentEditable) return;

            if (e.key.toLowerCase() === 'm' && !isLocked) {
                isMathModeActive = true;
                document.getElementById('canvas').style.cursor = 'crosshair';
            }
        });

        window.addEventListener('keyup', (e) => {
            if (e.key.toLowerCase() === 'm') {
                isMathModeActive = false;
                document.getElementById('canvas').style.cursor = 'default';
            }
        });

        // --- LOCK BUTTON ENGINE (READ-ONLY MODE) ---
        document.getElementById('lockBtn').addEventListener('click', () => {
            isLocked = !isLocked;
            const btn = document.getElementById('lockBtn');

            if (isLocked) {
                btn.innerHTML = '<i data-feather="lock"></i>';
                btn.classList.add('active');
                btn.setAttribute('title', 'Unlock Page');
                document.body.classList.add('locked-mode');

                if (currentTool !== 'hand' && currentTool !== 'pointer') setTool('hand');
            } else {
                btn.innerHTML = '<i data-feather="unlock"></i>';
                btn.classList.remove('active');
                btn.setAttribute('title', 'Lock Page (Read-Only)');
                document.body.classList.remove('locked-mode');
            }
            feather.replace();
        });

        // --- COPY TEXT ---
        document.getElementById('copyBtn').addEventListener('click', () => {
            if (!lastRecognizedText) return;
            navigator.clipboard.writeText(lastRecognizedText).then(() => {
                const btn = document.getElementById('copyBtn');
                btn.innerHTML = `<i data-feather="check" style="width:14px; margin-right:4px;"></i>Copied`;
                feather.replace();
                setTimeout(() => {
                    btn.innerHTML = `<i data-feather="copy" style="width:14px; margin-right:4px;"></i>Copy`;
                    feather.replace();
                }, 2000);
            });
        });

        // --- EXPORT TO SEARCHABLE PDF ---
        document.getElementById('shareBtn').addEventListener('click', () => {
            const { jsPDF } = window.jspdf;

            const pdf = new jsPDF({
                orientation: canvas.width > canvas.height ? 'landscape' : 'portrait',
                unit: 'px',
                format: [canvas.width, canvas.height]
            });

            pdf.setFillColor(isDarkMode ? '#121212' : '#fdfdff');
            pdf.rect(0, 0, canvas.width, canvas.height, 'F');
            pdf.addImage(canvas.toDataURL('image/png'), 'PNG', 0, 0, canvas.width, canvas.height);

            history.forEach(action => {
                if (action.type === 'text') {
                    const screenX = (action.x * cameraZoom) + cameraOffset.x;
                    const screenY = (action.y * cameraZoom) + cameraOffset.y;
                    pdf.setFontSize(action.size * cameraZoom);

                    const lines = action.text.split('\n');
                    const lineHeight = action.size * 1.2 * cameraZoom;
                    lines.forEach((line, i) => {
                        pdf.text(line, screenX, screenY + (i * lineHeight) + (action.size * cameraZoom * 0.8), { renderingMode: "invisible" });
                    });
                } else if (action.type === 'ocr_text') {
                    const screenX = (action.box.x * cameraZoom) + cameraOffset.x;
                    const screenY = (action.box.y * cameraZoom) + cameraOffset.y;
                    const fontSize = Math.max(16, action.box.h * 0.65) * cameraZoom;

                    pdf.setFontSize(fontSize);
                    pdf.text(action.text, screenX + 10, screenY + (action.box.h * cameraZoom / 2) + (fontSize * 0.3), { renderingMode: "invisible" });
                }
            });

            pdf.save(`Lecture-Notes-${Date.now()}.pdf`);
        });

        // --- AUTO-SAVE ENGINE (IndexedDB + Spatial Index Sync) ---
        function saveWorkspace() {
            rebuildSpatialIndex();

            if (currentPageId) {
                const activePage = pages.find(p => p.id === currentPageId);
                if (activePage) {
                    activePage.history = [...history];
                    activePage.bgMode = bgMode;
                    activePage.cameraOffset = { ...cameraOffset };
                    activePage.cameraZoom = cameraZoom;
                }
            }

            const pagesToSave = pages.map(page => ({
                ...page,
                history: page.history.map(item => item.type === 'image' ? { ...item, img: null } : item)
            }));

            EasyWriteStorage.saveDebounced({
                pages: pagesToSave,
                currentPageId,
                theme: isDarkMode ? 'dark' : 'light'
            });
        }

        async function loadWorkspace() {
            const saved = await EasyWriteStorage.load();

            if (saved && saved.theme === 'dark' && !isDarkMode) {
                document.getElementById('themeToggleBtn').click();
            }

            if (saved && Array.isArray(saved.pages) && saved.pages.length > 0) {
                pages = saved.pages;
                pages.forEach(page => {
                    page.history.forEach(item => {
                        if (item.type === 'image' && item.src) {
                            const img = new Image();
                            img.onload = () => redrawCanvas();
                            img.src = item.src;
                            item.img = img;
                        }
                    });
                });

                currentPageId = saved.currentPageId || pages[0].id;
                const activePage = pages.find(p => p.id === currentPageId);
                if (activePage) {
                    history = [...activePage.history];
                    bgMode = activePage.bgMode || 'ruled';
                    cameraOffset = activePage.cameraOffset || { x: 0, y: 0 };
                    cameraZoom = activePage.cameraZoom || 1;
                }
            } else {
                const initialId = generateId();
                pages = [{ id: initialId, title: 'Lecture 1', history: [], bgMode: 'ruled', cameraOffset: { x: 0, y: 0 }, cameraZoom: 1 }];
                currentPageId = initialId;
            }

            const btn = document.getElementById('bgToggleBtn');
            if (bgMode === 'grid') btn.innerHTML = '<i data-feather="grid"></i>';
            if (bgMode === 'ruled') btn.innerHTML = '<i data-feather="align-justify"></i>';
            if (bgMode === 'none') btn.innerHTML = '<i data-feather="square"></i>';
            feather.replace();

            rebuildSpatialIndex();
            renderSidebar();
            redrawCanvas();
        }

        // Sidebar Controls
        document.getElementById('sidebarToggleBtn').addEventListener('click', () => {
            document.getElementById('sidebar').classList.add('open');
        });
        document.getElementById('closeSidebarBtn').addEventListener('click', () => {
            document.getElementById('sidebar').classList.remove('open');
        });
        document.getElementById('addPageBtn').addEventListener('click', () => {
            createNewPage();
        });

        loadWorkspace();

        function resizeCanvas() {
            const rect = canvasContainer.getBoundingClientRect();
            const dpr = window.devicePixelRatio || 1;

            canvas.width = rect.width * dpr;
            canvas.height = rect.height * dpr;

            canvas.style.width = `${rect.width}px`;
            canvas.style.height = `${rect.height}px`;

            redrawCanvas();
        }

        window.addEventListener('resize', resizeCanvas);
        resizeCanvas();

        let eraserMode = 'stroke';

        document.getElementById('modeStrokeBtn').addEventListener('click', (e) => {
            eraserMode = 'stroke';
            e.target.classList.add('active'); document.getElementById('modePixelBtn').classList.remove('active');
        });
        document.getElementById('modePixelBtn').addEventListener('click', (e) => {
            eraserMode = 'pixel';
            e.target.classList.add('active'); document.getElementById('modeStrokeBtn').classList.remove('active');
        });

        let currentFont = "'Segoe Script', 'Bradley Hand', cursive";

        document.getElementById('fontSelect').addEventListener('change', (e) => {
            currentFont = e.target.value;
            const liveTextBox = document.getElementById('text-input');
            if (liveTextBox.style.display === 'block') {
                liveTextBox.style.fontFamily = currentFont;
            }
        });

        function setTool(toolName) {
            if (!tools[toolName]) return;
            if (isLocked && !['hand', 'pointer'].includes(toolName)) return;

            const isAlreadyActive = (currentTool === toolName);
            const hasMenu = ['pen', 'highlighter', 'eraser', 'rect', 'circle', 'line', 'diamond', 'arrow', 'text'].includes(toolName);

            if (isAlreadyActive && hasMenu) {
                document.getElementById('properties-panel').classList.toggle('active');
            } else {
                currentTool = toolName;
                Object.values(tools).forEach(btn => btn.classList.remove('active'));
                tools[toolName].classList.add('active');
                document.getElementById('properties-panel').classList.remove('active');

                const colorSection = document.querySelector('.color-row').parentElement;
                const eraserRow = document.getElementById('eraser-mode-row');
                const fontRow = document.getElementById('font-style-row');

                colorSection.style.display = currentTool === 'eraser' ? 'none' : 'block';
                eraserRow.style.display = currentTool === 'eraser' ? 'block' : 'none';
                fontRow.style.display = (currentTool === 'text' || currentTool === 'pen') ? 'block' : 'none';

                if (currentTool === 'highlighter') {
                    currentColor = highlighterColor;
                } else if (['pen', 'rect', 'circle', 'line', 'diamond', 'arrow', 'text'].includes(currentTool)) {
                    currentColor = penColor;
                }

                document.querySelectorAll('.color-swatch').forEach(s => {
                    s.classList.toggle('active', s.getAttribute('data-color') === currentColor);
                });
            }

            if (toolName !== 'select') activeSelection = null;

            canvas.style.cursor = toolName === 'hand' ? 'grab' : (toolName === 'select' ? 'default' : 'crosshair');
            redrawCanvas();
        }

        Object.keys(tools).forEach(key => tools[key].addEventListener('click', () => setTool(key)));

        document.querySelectorAll('.color-swatch').forEach(swatch => {
            swatch.addEventListener('click', (e) => {
                currentColor = e.target.getAttribute('data-color');

                if (currentTool === 'highlighter') {
                    highlighterColor = currentColor;
                } else {
                    penColor = currentColor;
                }

                document.querySelectorAll('.color-swatch').forEach(s => s.classList.remove('active'));
                e.target.classList.add('active');
            });
        });

        document.querySelectorAll('.width-btn').forEach(btn => {
            btn.addEventListener('click', (e) => {
                const targetBtn = e.target.closest('.width-btn');
                currentWidth = Number(targetBtn.getAttribute('data-width'));
                document.querySelectorAll('.width-btn').forEach(b => b.classList.remove('active'));
                targetBtn.classList.add('active');
            });
        });

        window.addEventListener('keydown', (e) => {
            if (e.target.tagName === 'DIV' && e.target.contentEditable === "true") return;

            if ((e.key === 'Delete' || e.key === 'Backspace') && activeSelection) {
                if (isLocked) return;
                e.preventDefault();

                let erasedTargets = [];

                if (activeSelection.type === 'group') {
                    for (let i = history.length - 1; i >= 0; i--) {
                        if (activeSelection.items.includes(history[i])) {
                            let removedItem = history.splice(i, 1)[0];
                            erasedTargets.push({ item: removedItem, originalIndex: i });
                        }
                    }
                } else {
                    const index = history.indexOf(activeSelection);
                    if (index > -1) {
                        let removedItem = history.splice(index, 1)[0];
                        erasedTargets.push({ item: removedItem, originalIndex: index });
                    }
                }

                if (erasedTargets.length > 0) {
                    history.push({ type: 'erase_record', targets: erasedTargets });
                    redoStack = [];
                    document.getElementById('undoBtn').disabled = false;
                    document.getElementById('redoBtn').disabled = true;

                    activeSelection = null;
                    canvas.style.cursor = 'default';

                    saveWorkspace();
                    redrawCanvas();
                }
                return;
            }

            if (e.code === 'Space') {
                e.preventDefault();
                if (!spacePressed && !isDrawing) {
                    spacePressed = true;
                    canvas.style.cursor = 'grab';
                }
                return;
            }

            if (e.ctrlKey || e.metaKey) {
                if (e.key === 'z') { e.preventDefault(); document.getElementById('undoBtn').click(); }
                if (e.key === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z')) { e.preventDefault(); document.getElementById('redoBtn').click(); }
            } else {
                if (isLocked) return;
                if (e.key.toLowerCase() === 'v') setTool('select');
                if (e.key.toLowerCase() === 'h') setTool('hand');
                if (e.key.toLowerCase() === 'p') setTool('pen');
                if (e.key.toLowerCase() === 'e') setTool('eraser');
                if (e.key.toLowerCase() === 't') setTool('text');
                if (e.key.toLowerCase() === 'r') setTool('rect');
                if (e.key.toLowerCase() === 'o') setTool('circle');
                if (e.key.toLowerCase() === 'l') setTool('line');
            }
        });

        window.addEventListener('keyup', (e) => {
            if (e.code === 'Space') {
                e.preventDefault();
                spacePressed = false;
                if (!isDragging) {
                    if (currentTool === 'hand') canvas.style.cursor = 'grab';
                    else if (currentTool === 'select') canvas.style.cursor = 'default';
                    else canvas.style.cursor = 'crosshair';
                }
            }
        });

        // --- BACKGROUND ENGINE LOGIC ---
        document.getElementById('bgToggleBtn').addEventListener('click', () => {
            if (bgMode === 'grid') bgMode = 'ruled';
            else if (bgMode === 'ruled') bgMode = 'none';
            else bgMode = 'grid';

            if (currentPageId) {
                const activePage = pages.find(p => p.id === currentPageId);
                if (activePage) activePage.bgMode = bgMode;
            }

            const btn = document.getElementById('bgToggleBtn');
            if (bgMode === 'grid') btn.innerHTML = '<i data-feather="grid"></i>';
            if (bgMode === 'ruled') btn.innerHTML = '<i data-feather="align-justify"></i>';
            if (bgMode === 'none') btn.innerHTML = '<i data-feather="square"></i>';
            feather.replace();

            saveWorkspace();
            redrawCanvas();
        });

        window.benchmarkCanvas = function (count = 10000) {
            const backup = [...history];
            history = [];
            for (let i = 0; i < count; i++) {
                const x = (Math.random() - 0.5) * 20000;
                const y = (Math.random() - 0.5) * 20000;
                history.push({
                    type: 'stroke', tool: 'pen', color: '#1e1e1e', width: 3,
                    points: [{ x, y, p: 0.5 }, { x: x + 20, y: y + 10, p: 0.5 }, { x: x + 40, y: y - 5, p: 0.5 }]
                });
            }
            rebuildSpatialIndex();

            const frames = 60;
            const t0 = performance.now();
            for (let f = 0; f < frames; f++) {
                cameraOffset.x += 5;
                redrawCanvas();
            }
            const elapsed = performance.now() - t0;
            const avgMs = elapsed / frames;
            console.log(`[Quadtree Benchmark] ${count} strokes | ${avgMs.toFixed(2)} ms/frame (~${Math.min(60, 1000 / avgMs).toFixed(1)} FPS)`);

            history = backup;
            rebuildSpatialIndex();
            redrawCanvas();
        };