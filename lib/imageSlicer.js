// Client-side Canvas slicer for full 2D floor plans and 3D multi-view sheets.
// Detects panel gutters (for multi-panel sheets) or creates overlapping room-zone cutouts (for continuous plans).

function loadImg(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = (e) => {
      URL.revokeObjectURL(url);
      reject(e);
    };
    img.src = url;
  });
}

function cropToFile(img, sx, sy, sw, sh, filename) {
  return new Promise((resolve) => {
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(sw));
    canvas.height = Math.max(1, Math.round(sh));
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(
      (blob) => {
        resolve(new File([blob], filename, { type: "image/jpeg" }));
      },
      "image/jpeg",
      0.92
    );
  });
}

// Detect uniform light/dark gutter bands on a downscaled canvas
function findBands(profile, minGap, minSpan) {
  const spans = [];
  let start = -1;
  for (let i = 0; i < profile.length; i++) {
    if (!profile[i]) {
      if (start < 0) start = i;
    } else if (start >= 0) {
      if (i - start >= minSpan) spans.push([start, i]);
      start = -1;
    }
  }
  if (start >= 0 && profile.length - start >= minSpan) spans.push([start, profile.length]);
  // Merge tiny gaps
  const merged = [];
  for (const s of spans) {
    if (merged.length && s[0] - merged[merged.length - 1][1] < minGap) {
      merged[merged.length - 1][1] = s[1];
    } else {
      merged.push(s);
    }
  }
  return merged;
}

function detectPanels(img) {
  const scale = Math.min(1, 400 / Math.max(img.width, img.height));
  const w = Math.max(10, Math.round(img.width * scale));
  const h = Math.max(10, Math.round(img.height * scale));
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d");
  ctx.drawImage(img, 0, 0, w, h);
  const { data } = ctx.getImageData(0, 0, w, h);

  const isBlankRow = new Array(h).fill(true);
  const isBlankCol = new Array(w).fill(true);

  for (let y = 0; y < h; y++) {
    let rowUniform = true;
    const r0 = data[y * w * 4];
    const g0 = data[y * w * 4 + 1];
    const b0 = data[y * w * 4 + 2];
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      const diff = Math.abs(data[idx] - r0) + Math.abs(data[idx + 1] - g0) + Math.abs(data[idx + 2] - b0);
      if (diff > 28) {
        rowUniform = false;
        isBlankCol[x] = false;
      }
    }
    isBlankRow[y] = rowUniform;
  }

  const rowBands = findBands(isBlankRow, 4, Math.max(18, Math.round(h * 0.12)));
  const colBands = findBands(isBlankCol, 4, Math.max(18, Math.round(w * 0.12)));

  if (rowBands.length * colBands.length >= 2) {
    const boxes = [];
    for (const [y0, y1] of rowBands) {
      for (const [x0, x1] of colBands) {
        boxes.push([
          Math.round((x0 / w) * img.width),
          Math.round((y0 / h) * img.height),
          Math.round(((x1 - x0) / w) * img.width),
          Math.round(((y1 - y0) / h) * img.height),
        ]);
      }
    }
    return boxes;
  }
  return null;
}

function toPreviewBase64(img, maxDim = 1280) {
  const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(img.width * scale));
  c.height = Math.max(1, Math.round(img.height * scale));
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", 0.85).split(",")[1];
}

/**
 * Slices a full 2D plan or 3D sheet into section cutouts.
 * Uses Gemini Vision (/api/panel/detect-cuts) to find exact room/panel boxes,
 * then crops high-res sections via HTML5 Canvas. Falls back to gutter/zone slicing.
 */
export async function sliceImageIntoSections(file, { mode = "2d", roomHints = [], anglePrompt = "" } = {}) {
  const img = await loadImg(file);
  const W = img.width;
  const H = img.height;
  const base = file.name.replace(/\.[^.]+$/, "");
  const category = mode === "2d" ? "2d-drawing" : "3d-view";

  const results = [
    {
      file: await cropToFile(img, 0, 0, W, H, `${base}_overview.jpg`),
      description: mode === "2d" ? "Final plan, whole flat" : "Overview",
      room: mode === "2d" ? "Final plan, whole flat" : "Whole flat",
      angle: "Overview",
      category,
    },
  ];

  // 1. Ask Gemini Vision for exact room / panel bounding boxes
  try {
    const imageBase64 = toPreviewBase64(img);
    const resp = await fetch("/api/panel/detect-cuts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ imageBase64, mimeType: "image/jpeg", mode, roomHints, anglePrompt }),
    });
    if (resp.ok) {
      const json = await resp.json();
      if (json.ok && Array.isArray(json.cuts) && json.cuts.length >= 2) {
        const pad = 0.02; // 2% padding around detected room/panel
        for (let i = 0; i < json.cuts.length; i++) {
          const { room, angle, description, box } = json.cuts[i];
          const [ymin, xmin, ymax, xmax] = box;
          const x0 = Math.max(0, (xmin / 1000 - pad) * W);
          const y0 = Math.max(0, (ymin / 1000 - pad) * H);
          const x1 = Math.min(W, (xmax / 1000 + pad) * W);
          const y1 = Math.min(H, (ymax / 1000 + pad) * H);
          if (x1 - x0 < 20 || y1 - y0 < 20) continue;
          const safeRoom = room.toLowerCase().replace(/[^a-z0-9]+/g, "_").slice(0, 20) || `sec${i + 1}`;
          results.push({
            file: await cropToFile(img, x0, y0, x1 - x0, y1 - y0, `${base}_${safeRoom}_${i + 1}.jpg`),
            description: mode === "2d" ? description : description || `${angle || "Inside room"}`,
            room,
            angle: angle || (mode === "2d" ? "2D Plan" : "Inside room"),
            category,
          });
        }
        if (results.length > 1) return results;
      }
    }
  } catch {
    // fall through to deterministic canvas slicing
  }

  // Try panel/gutter detection first (great for 3D sheets or multi-detail 2D sheets)
  const panels = detectPanels(img);
  if (panels && panels.length >= 2) {
    for (let i = 0; i < panels.length; i++) {
      const [sx, sy, sw, sh] = panels[i];
      const label = roomHints[i] || `Section ${i + 1}`;
      results.push({
        file: await cropToFile(img, sx, sy, sw, sh, `${base}_sec${i + 1}.jpg`),
        description: mode === "2d" ? "Detail from the final plan" : `${label} view`,
        room: label,
        category,
      });
    }
    return results;
  }

  // Fallback for continuous full-flat 2D floor plans or panoramic sheets:
  // 5 overlapping detail zones (Top-Left, Top-Right, Center, Bottom-Left, Bottom-Right)
  const zones = [
    { name: roomHints[0] || "Zone 1 (Top-Left)", x: 0, y: 0, w: 0.56, h: 0.56 },
    { name: roomHints[1] || "Zone 2 (Top-Right)", x: 0.44, y: 0, w: 0.56, h: 0.56 },
    { name: roomHints[2] || "Zone 3 (Center)", x: 0.22, y: 0.22, w: 0.56, h: 0.56 },
    { name: roomHints[3] || "Zone 4 (Bottom-Left)", x: 0, y: 0.44, w: 0.56, h: 0.56 },
    { name: roomHints[4] || "Zone 5 (Bottom-Right)", x: 0.44, y: 0.44, w: 0.56, h: 0.56 },
  ];

  for (let i = 0; i < zones.length; i++) {
    const z = zones[i];
    results.push({
      file: await cropToFile(img, z.x * W, z.y * H, z.w * W, z.h * H, `${base}_cut${i + 1}.jpg`),
      description: mode === "2d" ? "Detail from the final plan" : `${z.name} detail`,
      room: z.name,
      category,
    });
  }

  return results;
}
