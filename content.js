/**
 * ConnectPulse - LinkedIn Contact Extractor
 * Content Script
 */

const LOG_PREFIX = "[ConnectPulse]";

// Utility to wait for elements
const waitForElement = (selector, timeout = 5000) => {
  return new Promise((resolve, reject) => {
    const el = document.querySelector(selector);
    if (el) return resolve(el);

    const observer = new MutationObserver(() => {
      const el = document.querySelector(selector);
      if (el) {
        observer.disconnect();
        resolve(el);
      }
    });

    observer.observe(document.body, { childList: true, subtree: true });
    setTimeout(() => {
      observer.disconnect();
      reject(new Error(`Timeout waiting for selector: ${selector}`));
    }, timeout);
  });
};

// UI Template
const createConnectPulseUI = () => {
  if (document.getElementById('connectpulse-container')) return;

  const container = document.createElement('div');
  container.id = 'connectpulse-container';

  container.innerHTML = `
    <div class="cp-header">
      <div class="cp-logo">
        <svg viewBox="0 0 24 24">
          <path d="M10 13a5 5 0 007.54.54l3-3a5 5 0 00-7.07-7.07l-1.72 1.71" />
          <path d="M14 11a5 5 0 00-7.54-.54l-3 3a5 5 0 007.07 7.07l1.71-1.71" />
          <path d="M12 20v-4" />
          <path d="M12 8V4" />
        </svg>
      </div>
      <h2 class="cp-title">ConnectPulse</h2>
    </div>

    <div class="cp-info-group">
      <span class="cp-label">Contact Name</span>
      <span class="cp-value" id="cp-name-val">Searching...</span>
    </div>

    <div class="cp-info-group">
      <span class="cp-label">Phone & Email</span>
      <span class="cp-value" id="cp-contact-data-val">
        <span class="cp-item-not-found">Waiting...</span>
      </span>
    </div>

    <div class="cp-info-group">
      <span class="cp-label">Websites & Socials</span>
      <ul id="cp-links-list" style="margin: 0; padding: 0; list-style: none;">
        <li class="cp-item-not-found">Waiting...</li>
      </ul>
    </div>

    <button id="cp-extract-btn" class="cp-btn-extract">
      <div class="cp-loader" id="cp-loader"></div>
      <span id="cp-btn-text">Refresh Details</span>
    </button>
    <div class="cp-status-msg" id="cp-status-msg">Auto-extracting data...</div>
  `;

  document.body.appendChild(container);

  document.getElementById('cp-extract-btn').addEventListener('click', handleExtract);
  
  // Auto-run extraction after UI is ready
  setTimeout(handleExtract, 1000);
};

// Extraction Logic
const handleExtract = async () => {
  const btnText = document.getElementById('cp-btn-text');
  const loader = document.getElementById('cp-loader');
  const statusMsg = document.getElementById('cp-status-msg');

  // Set loading state
  btnText.textContent = "Extracting...";
  loader.style.display = "block";
  document.getElementById('cp-extract-btn').disabled = true;

  try {
    // 1. Get user name from page (Always do this first)
    const nameSelectors = [
      'h1.text-heading-xlarge', 
      '.pv-text-details__left-panel h1', 
      '[data-test-row-lockups-name]', 
      'h1', 
      '.artdeco-entity-lockup__title'
    ];
    let name = "Unknown Profile";
    for (const sel of nameSelectors) {
      const el = document.querySelector(sel);
      if (el && el.innerText.trim()) {
        name = el.innerText.trim();
        break;
      }
    }
    if (name === "Unknown Profile") {
        const titleName = document.title.split('|')[0].trim();
        if (titleName && !titleName.includes('LinkedIn')) name = titleName;
    }
    document.getElementById('cp-name-val').textContent = name;

    // 2. Initial Data Objects
    let email = "Not found";
    let phone = "Not found";
    let links = [];

    // 3. Scan the visible text nodes first (Safe Bio Scan)
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null, false);
    let n;
    const emailRegex = /[a-zA-Z0-9._%+-]+@(?:gmail|outlook|yahoo|company|protonmail|hotmail|icloud|live|me|mac)\.[a-zA-Z]{2,6}/i;
    while (n = walker.nextNode()) {
        const text = n.textContent;
        if (text.includes('@')) {
            const match = text.match(emailRegex);
            if (match) {
                email = match[0] + " (Bio Scanned)";
                break;
            }
        }
    }

    // 4. Try to open and scan Contact Info modal
    const contactInfoSelectors = ['a[href*="/contact-info"]', '#top-card-text-details-contact-info', '.contact-info-link', '.pv-text-details__right-panel-item-link'];
    let contactInfoLink = null;
    for (const sel of contactInfoSelectors) {
        contactInfoLink = document.querySelector(sel);
        if (contactInfoLink) break;
    }

    if (contactInfoLink) {
        contactInfoLink.click();
        await new Promise(r => setTimeout(r, 1800)); 
        
        // Scan modal specifically for mailto and tel
        const mailto = document.querySelector('a[href^="mailto:"]');
        if (mailto) email = mailto.innerText.trim();
        
        const tel = document.querySelector('a[href^="tel:"]');
        if (tel) phone = tel.innerText.trim();

        // Scan for links in modal
        const modalLinks = document.querySelectorAll('.artdeco-modal a');
        modalLinks.forEach(a => {
            const href = a.getAttribute('href');
            if (href && !href.startsWith('mailto:') && !href.startsWith('tel:')) {
                if (href.includes('linkedin.com') && !href.includes('/in/')) return;
                let label = a.innerText.replace(/\s+/g, ' ').trim() || 'Website';
                if (!links.some(l => l.url === href)) links.push({ url: href, label: label });
            }
        });

        // Close modal
        const closeBtn = document.querySelector('button[aria-label="Dismiss"], .artdeco-modal__dismiss');
        if (closeBtn) closeBtn.click();
    }

    // 5. NUCLEAR SOURCE SCAN (Absolute Final Root Try)
    if (email === "Not found") {
        const rawSource = document.documentElement.innerHTML;
        const nuclearMatch = rawSource.match(/[a-zA-Z0-9._%+-]+@(?:gmail|outlook|yahoo|company|protonmail|hotmail|icloud|live|me|mac)\.[a-zA-Z]{2,6}/i);
        if (nuclearMatch) email = nuclearMatch[0] + " (Root Source)";
    }

    // 6. SMART GUESSING FALLBACK (If still not found)
    if (email === "Not found") {
        const companyEl = document.querySelector('.pv-entity__secondary-title, .pv-top-card-v2-section__company-name, [data-field="experience_company"]');
        const company = companyEl ? companyEl.innerText.trim().replace(/\s+/g, '').toLowerCase() : "";
        if (company && name !== "Unknown Profile") {
            const cleanName = name.toLowerCase().replace(/[^a-z0-9]/g, '');
            const guessedEmail = `${cleanName}@${company}.com`;
            email = `Suggested: ${guessedEmail}`;
        }
    }

    // Update UI Results
    const contactEl = document.getElementById('cp-contact-data-val');
    if (email === "Not found") {
        const searchUrl = `https://www.google.com/search?q=${encodeURIComponent(name)}+linkedin+email+gmail`;
        contactEl.innerHTML = `
            <div style="font-size: 0.85rem; color: #fbbf24; margin-bottom: 0.5rem;">Root email restricted by user privacy.</div>
            <a href="${searchUrl}" target="_blank" style="display: block; background: rgba(99, 102, 241, 0.1); padding: 0.5rem; border-radius: 0.5rem; color: #06b6d2; font-size: 0.8rem; text-align: center; text-decoration: none; border: 1px solid rgba(6, 182, 210, 0.2);">
               Find email on Google for ${name}
            </a>
        `;
    } else {
        contactEl.innerHTML = `
            <div style="font-size: 0.85rem; padding-bottom: 0.3rem; word-break: break-all;">
              <span style="color: #6366f1; margin-right: 0.5rem;">📧</span> ${email}
            </div>
            <div style="font-size: 0.85rem;">
              <span style="color: #6366f1; margin-right: 0.5rem;">📞</span> ${phone}
            </div>
        `;
    }

    const linksEl = document.getElementById('cp-links-list');
    if (links.length > 0) {
        linksEl.innerHTML = links.map(li => `
            <li style="margin-top: 0.5rem; display: flex; align-items: center; gap: 0.5rem;">
                <span style="color: #06b6d4; font-size: 0.8rem;">🔗</span>
                <a href="${li.url}" target="_blank" style="color: #94a3b8; text-decoration: none; font-size: 0.8rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 220px;">
                   ${li.label}
                </a>
            </li>
        `).join('');
    } else {
        linksEl.innerHTML = '<li class="cp-item-not-found">No social links detected</li>';
    }

    statusMsg.textContent = "Root system scan complete!";
    statusMsg.style.color = "#4ade80";

  } catch (error) {
    console.error(LOG_PREFIX, "Extraction error:", error);
    statusMsg.textContent = "Scan limited: Profile restricted.";
    statusMsg.style.color = "#fbbf24";
  } finally {
    btnText.textContent = "Re-Scan Profile";
    loader.style.display = "none";
    document.getElementById('cp-extract-btn').disabled = false;
  }
};

// Listen for page navigation (LinkedIn is a SPA)
let lastUrl = location.href;
const checkUrlChange = () => {
  if (location.href !== lastUrl) {
    lastUrl = location.href;
    if (location.href.includes('/in/')) {
        setTimeout(createConnectPulseUI, 2000);
    } else {
        const existing = document.getElementById('connectpulse-container');
        if (existing) existing.remove();
    }
  }
};

// Initial run
if (location.href.includes('/in/')) {
  // Wait longer for SPA elements to settle
  setTimeout(createConnectPulseUI, 3000);
}

// Watch for SPA URL changes
const observer = new MutationObserver(() => checkUrlChange());
observer.observe(document.querySelector('head'), { childList: true, subtree: true });
