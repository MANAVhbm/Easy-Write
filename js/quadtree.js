// js/quadtree.js - Spatial index for O(log N) viewport culling and hit-testing

class QuadtreeNode {
    constructor(bounds, depth = 0, maxItems = 12, maxDepth = 8) {
        this.bounds = bounds; // { x, y, w, h }
        this.depth = depth;
        this.maxItems = maxItems;
        this.maxDepth = maxDepth;
        this.items = []; // { action, box, z }
        this.children = null;
    }

    static intersects(a, b) {
        return !(
            a.x + a.w < b.x ||
            b.x + b.w < a.x ||
            a.y + a.h < b.y ||
            b.y + b.h < a.y
        );
    }

    subdivide() {
        const { x, y, w, h } = this.bounds;
        const hw = w / 2;
        const hh = h / 2;
        const nextDepth = this.depth + 1;
        this.children = [
            new QuadtreeNode({ x, y, w: hw, h: hh }, nextDepth, this.maxItems, this.maxDepth),
            new QuadtreeNode({ x: x + hw, y, w: hw, h: hh }, nextDepth, this.maxItems, this.maxDepth),
            new QuadtreeNode({ x, y: y + hh, w: hw, h: hh }, nextDepth, this.maxItems, this.maxDepth),
            new QuadtreeNode({ x: x + hw, y: y + hh, w: hw, h: hh }, nextDepth, this.maxItems, this.maxDepth),
        ];
    }

    insert(entry) {
        if (!QuadtreeNode.intersects(this.bounds, entry.box)) return false;

        if (!this.children) {
            if (this.items.length < this.maxItems || this.depth >= this.maxDepth) {
                this.items.push(entry);
                return true;
            }
            this.subdivide();
            const oldItems = this.items;
            this.items = [];
            for (const item of oldItems) {
                this._insertIntoChildOrStay(item);
            }
        }
        this._insertIntoChildOrStay(entry);
        return true;
    }

    _insertIntoChildOrStay(entry) {
        let hitChild = null;
        let hitCount = 0;
        for (const child of this.children) {
            if (QuadtreeNode.intersects(child.bounds, entry.box)) {
                hitChild = child;
                hitCount++;
            }
        }
        // Only push down if it fits cleanly in a single quadrant; otherwise keep here
        if (hitCount === 1) {
            hitChild.insert(entry);
        } else {
            this.items.push(entry);
        }
    }

    query(range, out = []) {
        if (!QuadtreeNode.intersects(this.bounds, range)) return out;
        for (const entry of this.items) {
            if (QuadtreeNode.intersects(entry.box, range)) {
                out.push(entry);
            }
        }
        if (this.children) {
            for (const child of this.children) {
                child.query(range, out);
            }
        }
        return out;
    }
}

class SpatialIndex {
    constructor() {
        this.root = new QuadtreeNode({ x: -10000, y: -10000, w: 20000, h: 20000 });
        this.overflow = [];
    }

    rebuild(history, getBoundsFn) {
        let minX = -5000, minY = -5000, maxX = 5000, maxY = 5000;
        const entries = [];

        for (let i = 0; i < history.length; i++) {
            const action = history[i];
            if (!action || action.type === 'erase_record') continue;
            const box = getBoundsFn(action);
            if (!box) continue;
            if (box.x < minX) minX = box.x;
            if (box.y < minY) minY = box.y;
            if (box.x + box.w > maxX) maxX = box.x + box.w;
            if (box.y + box.h > maxY) maxY = box.y + box.h;
            entries.push({ action, box, z: i });
        }

        const pad = 2000;
        this.root = new QuadtreeNode({
            x: minX - pad,
            y: minY - pad,
            w: (maxX - minX) + pad * 2,
            h: (maxY - minY) + pad * 2,
        });
        this.overflow = [];

        for (const entry of entries) {
            if (!this.root.insert(entry)) this.overflow.push(entry);
        }
    }

    insert(action, box, z) {
        if (!box) return;
        const entry = { action, box, z };
        if (!this.root.insert(entry)) this.overflow.push(entry);
    }

    queryOrdered(range) {
        const hits = this.root.query(range, []);
        for (const entry of this.overflow) {
            if (QuadtreeNode.intersects(entry.box, range)) hits.push(entry);
        }
        hits.sort((a, b) => a.z - b.z);
        return hits;
    }
}