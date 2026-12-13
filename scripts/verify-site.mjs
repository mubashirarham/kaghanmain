import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const root = process.cwd();
const errors = [];

const jsFiles = [
  'service-worker.js',
  'assets/js/db.js',
  'assets/js/shared.js',
  'assets/js/plot-map.js',
  'assets/js/spatial-explorer.js',
  'assets/js/full-map.js',
  'assets/js/admin-profolio-listing.js',
  'assets/js/admin-map-picker.js',
  'assets/js/admin-invoice-generator.js'
];

for (const rel of jsFiles) {
  const full = path.join(root, rel);
  if (!fs.existsSync(full)) {
    errors.push(`Missing JS file: ${rel}`);
    continue;
  }
  const src = fs.readFileSync(full, 'utf8');
  try {
    new vm.Script(src, { filename: rel });
  } catch (e) {
    errors.push(`JS syntax error in ${rel}: ${e.message}`);
  }
}

const htmlFiles = [
  'index.html',
  'map.html',
  'projects.html',
  'property.html',
  'project-detail.html',
  'about.html',
  'contact.html',
  'blog.html',
  'admin/index.html'
];

const ssrRequiredIds = {
  'index.html': ['hero-badge-wrap', 'hero-badge', 'hero-title', 'hero-subtitle', 'home-projects-section', 'home-projects-grid', 'home-listings-grid', 'home-seo-section', 'seo-eyebrow', 'seo-heading', 'seo-body', 'home-faq-list'],
  'map.html': ['kp-boot-loader-text', 'info-map-title', 'info-plot-total', 'pc-coords'],
  'projects.html': ['results-count', 'properties-card-list'],
  'property.html': ['detail-h1', 'detail-urgency-pill', 'rail-price', 'mobile-cta-price', 'spec-plot', 'spec-size', 'property-description', 'gallery-main-photo'],
  'project-detail.html': ['proj-hero-title', 'proj-hero-badge', 'proj-hero-subtitle', 'proj-hero-desc', 'proj-cover-img', 'project-plots-grid'],
  'about.html': ['about-title', 'about-bio']
};

for (const rel of htmlFiles) {
  const full = path.join(root, rel);
  if (!fs.existsSync(full)) {
    errors.push(`Missing HTML file: ${rel}`);
    continue;
  }
  const html = fs.readFileSync(full, 'utf8');
  // Validate inline scripts syntax
  const scriptRe = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  let idx = 0;
  while ((m = scriptRe.exec(html)) !== null) {
    const typeAttr = (m[0].match(/type=["']([^"']+)["']/i) || [])[1] || '';
    if (typeAttr && !/javascript/i.test(typeAttr)) continue;
    idx++;
    try {
      new vm.Script(m[1], { filename: `${rel}#script-${idx}` });
    } catch (e) {
      errors.push(`Inline script syntax error in ${rel} (#${idx}): ${e.message}`);
    }
  }
  for (const id of ssrRequiredIds[rel] || []) {
    if (!new RegExp(`id=["']${id}["']`).test(html)) {
      errors.push(`Missing required SSR hook id="${id}" in ${rel}`);
    }
  }
}

// Check Netlify SSR & Build-On-Demand Durable API modules exist
for (const fnRel of ['netlify/functions/ssr.mjs', 'netlify/functions/api-live.mjs', 'netlify/functions/revalidate.mjs']) {
  if (!fs.existsSync(path.join(root, fnRel))) {
    errors.push(`Missing ${fnRel}`);
  }
}

// Check CSS design tokens & CAD tile manifest exist
const css = fs.readFileSync(path.join(root, 'assets/css/style.css'), 'utf8');
if (!css.includes('#0f766e') || !css.includes('#0a0d12') || !css.includes('JetBrains Mono')) {
  errors.push('assets/css/style.css is missing core architectural tokens or typography');
}
if (!fs.existsSync(path.join(root, 'assets/cad-tiles/margalla-enclave/manifest.json'))) {
  errors.push('Missing CAD tiles manifest.json');
}

// Check multi-society maps catalog & manifests
const mapsCatalogPath = path.join(root, 'assets/maps/maps.json');
if (!fs.existsSync(mapsCatalogPath)) {
  errors.push('Missing multi-society catalog assets/maps/maps.json');
} else {
  try {
    const cat = JSON.parse(fs.readFileSync(mapsCatalogPath, 'utf8'));
    if (!Array.isArray(cat.societies) || cat.societies.length < 4) {
      errors.push('assets/maps/maps.json should contain at least 4 societies');
    } else {
      for (const s of cat.societies) {
        const base = s.assetBase || `assets/maps/${s.slug}`;
        for (const reqFile of ['meta.json', 'plots-compact.json', 'landuse-compact.json', 'labels.json', 'dims/0.json']) {
          if (!fs.existsSync(path.join(root, base, reqFile))) {
            errors.push(`Missing ${base}/${reqFile} for society ${s.slug}`);
          }
        }
      }
    }
  } catch (e) {
    errors.push(`Invalid JSON in assets/maps/maps.json: ${e.message}`);
  }
}

if (errors.length) {
  console.error('BUILD / VERIFICATION FAILED:\n' + errors.map(e => ' - ' + e).join('\n'));
  process.exit(1);
}
console.log('Kaghan Properties Build & Architecture Verification Passed (JS, HTML, SSR hooks, CSS tokens, CAD manifest).');
