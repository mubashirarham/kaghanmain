// Kaghan Properties — Pakistani Real Estate Invoice, Bayana Receipt & Transfer Sheet Generator
// Supports 4 authentic Pakistani local property document types:
//   1. Token Money / Bayana Receipt-cum-Agreement (CNIC, S/o, Forfeiture/Double-Return, 2 Witnesses)
//   2. Brokerage / Commission Invoice (FBR NTN, STRN/ICT Sales Tax, ATL Filer status, Pay Order)
//   3. Booking / Down Payment / Installment Receipt (File/Membership #, Installment schedule lines)
//   4. Transfer / NDC & Tax Settlement Sheet (DHA/CDA/Bahria Fees, FBR 236K / 236C WHT breakdown)
// Includes Pakistani Rupees Amount-in-Words (Crore / Lakh), Auto-Fill from Firestore Listings,
// Live A4 Letterhead Preview, Clean A4 Print/PDF Export, WhatsApp Summary Copy, and Firestore History.

(function () {
    const DOC_TYPES = {
        bayana: {
            title: 'TOKEN MONEY / BAYANA RECEIPT',
            subtitle: 'Provisional Earnest Money Receipt-cum-Agreement (Pakistan Real Estate)',
            prefix: 'KP-BYN',
            defaultStatus: 'token_locked',
            defaultItems: [
                { desc: 'Token Money / Bayana Amount Received Today', amount: 500000 }
            ],
            defaultClauses: [
                'This Token / Bayana locks the above-mentioned property at the agreed sale price until the final due date.',
                'If the Purchaser fails to pay the remaining balance and complete transfer/NDC formalities by the due date, the paid Token / Bayana amount shall stand forfeited as mutually agreed.',
                'If the Seller backs out or fails to deliver clear title/NDC by the due date, the Seller shall refund DOUBLE (2x) the paid Token / Bayana amount to the Purchaser.',
                'The Seller guarantees the property is free from all encumbrances, bank mortgages, litigation, and outstanding society dues.',
                'Authorized agency commission (1% from Buyer & 1% from Seller, unless specified otherwise) is payable upon transfer/registry execution.'
            ]
        },
        commission: {
            title: 'REAL ESTATE COMMISSION INVOICE',
            subtitle: 'Authorized Property Consultant & Brokerage Fee Invoice (FBR Compliant)',
            prefix: 'KP-COM',
            defaultStatus: 'unpaid',
            defaultItems: [
                { desc: 'Real Estate Brokerage & Advisory Commission (1% on Deal Value)', amount: 250000 },
                { desc: 'Plot Verification, Site Demarcation & File Documentation Charges', amount: 15000 }
            ],
            defaultClauses: [
                'This invoice covers professional real estate brokerage, market advisory, and transfer coordination services rendered for the cited property.',
                'All statutory FBR withholding taxes (Sec 236C / 236K), Capital Value Tax (CVT), Stamp Duty, and Society Transfer/NDC fees are the direct responsibility of Buyer/Seller.',
                'Payments via Crossed Cheque / Pay Order / IBFT should be made payable to the Agency Title stated above. Official receipt stands valid subject to instrument clearance.'
            ]
        },
        installment: {
            title: 'BOOKING / INSTALLMENT RECEIPT',
            subtitle: 'Plot Booking, Down Payment & Periodic Installment Voucher',
            prefix: 'KP-INS',
            defaultStatus: 'paid',
            defaultItems: [
                { desc: 'Booking / Down Payment Installment', amount: 1500000 },
                { desc: 'Form Processing & Membership Registration Fee', amount: 25000 }
            ],
            defaultClauses: [
                'Received with thanks the above payment towards booking / installment of the specified plot/file.',
                'Payment received via Cheque / Pay Order / Bank Transfer is subject to realization in the designated account.',
                'Please retain this official receipt for adjustment against final allotment / transfer ledger.'
            ]
        },
        transfer: {
            title: 'TRANSFER / NDC & TAX SETTLEMENT SHEET',
            subtitle: 'DHA / CDA / Bahria Enclave Transfer, FBR WHT & Closing Breakdown',
            prefix: 'KP-TRF',
            defaultStatus: 'partial',
            defaultItems: [
                { desc: 'Society Transfer & NDC Fee (DHA / Bahria / CDA)', amount: 185000 },
                { desc: 'Membership / Urgent Verification & File Processing Fee', amount: 45000 },
                { desc: 'FBR Sec 236K Buyer Advance Tax (Filer / Non-Filer WHT)', amount: 300000 },
                { desc: 'Stamp Duty & Capital Value Tax (CVT) Estimate', amount: 120000 },
                { desc: 'Agency Brokerage / Transfer Facilitation Commission', amount: 200000 }
            ],
            defaultClauses: [
                'FBR Withholding Tax rates (Sec 236K for Purchaser & Sec 236C for Seller) are governed by the Active Taxpayer List (ATL) status on the date of transfer.',
                'Society Transfer / NDC / Membership fees are payable via separate Pay Orders directly in favor of the concerned Housing Authority (DHA / Bahria / Vision Group / FGEHA).',
                'This settlement statement summarizes closing obligations for transparent execution between Buyer, Seller, and Authorized Consultant.'
            ]
        }
    };

    const STATUS_BADGES = {
        paid:         { label: 'PAID',         bg: '#ECFDF5', border: '#10B981', text: '#047857' },
        token_locked: { label: 'TOKEN LOCKED', bg: '#FEF3C7', border: '#D97706', text: '#92400E' },
        partial:      { label: 'PARTIAL PAID', bg: '#EFF6FF', border: '#3B82F6', text: '#1D4ED8' },
        unpaid:       { label: 'UNPAID / DUE', bg: '#FEF2F2', border: '#EF4444', text: '#B91C1C' },
        void:         { label: 'VOID',         bg: '#F1F5F9', border: '#94A3B8', text: '#475569' }
    };

    let cachedInvoices = [];
    let activeDocType = 'bayana';
    let currentEditingId = '';
    let lineItems = [];
    let mounted = false;

    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
        }[c]));
    }

    function fmtPKR(val) {
        const n = Number(val) || 0;
        return 'PKR ' + Math.round(n).toLocaleString('en-PK');
    }

    // Authentic Pakistani Numbering System Words (Arab, Crore, Lakh, Thousand)
    function pkrToWords(num) {
        const n = Math.floor(Math.abs(Number(num) || 0));
        if (n === 0) return 'Zero Rupees Only';
        const ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
            'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
        const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

        function under100(x) {
            if (x < 20) return ones[x];
            return tens[Math.floor(x / 10)] + (x % 10 ? ' ' + ones[x % 10] : '');
        }
        function under1000(x) {
            if (x < 100) return under100(x);
            return ones[Math.floor(x / 100)] + ' Hundred' + (x % 100 ? ' ' + under100(x % 100) : '');
        }

        const parts = [];
        let rem = n;
        const arab = Math.floor(rem / 1000000000); rem %= 1000000000;
        const crore = Math.floor(rem / 10000000); rem %= 10000000;
        const lakh = Math.floor(rem / 100000); rem %= 100000;
        const thousand = Math.floor(rem / 1000); rem %= 1000;

        if (arab) parts.push(under1000(arab) + ' Arab');
        if (crore) parts.push(under1000(crore) + ' Crore');
        if (lakh) parts.push(under100(lakh) + ' Lakh');
        if (thousand) parts.push(under100(thousand) + ' Thousand');
        if (rem) parts.push(under1000(rem));

        return 'Rupees ' + parts.join(' ') + ' Only';
    }

    function todayISO() {
        const d = new Date();
        return d.toISOString().slice(0, 10);
    }

    function addDaysISO(days) {
        const d = new Date();
        d.setDate(d.getDate() + days);
        return d.toISOString().slice(0, 10);
    }

    function nextInvoiceNumber(docType) {
        const yr = new Date().getFullYear();
        const pref = (DOC_TYPES[docType] || DOC_TYPES.bayana).prefix;
        const seq = String((cachedInvoices.length || 0) + 1).padStart(4, '0');
        return `${pref}-${yr}-${seq}`;
    }

    function g(id) { return document.getElementById(id); }
    function gv(id) { const el = g(id); return el ? el.value.trim() : ''; }
    function gn(id) { const el = g(id); return el ? (parseFloat(el.value) || 0) : 0; }
    function sv(id, v) { const el = g(id); if (el) el.value = (v == null ? '' : v); }

    function getAgencyInfo() {
        const s = (typeof window.cachedSettings === 'object' && window.cachedSettings) || {};
        const c = s.contact || {};
        return {
            name: gv('inv-agency-name') || s.siteName || 'Kaghan Properties',
            phone: gv('inv-agency-phone') || c.phone || s.phone || '+92 300 5551234',
            email: gv('inv-agency-email') || c.email || s.email || 'info@kaghanproperties.com',
            address: gv('inv-agency-address') || c.address || s.address || 'Islamabad • DHA Margalla Enclave & CDA Zone IV',
            ntn: gv('inv-agency-ntn') || '',
            dealerReg: gv('inv-agency-reg') || ''
        };
    }

    function setDocType(type, resetDefaults = true) {
        if (!DOC_TYPES[type]) type = 'bayana';
        activeDocType = type;

        Object.keys(DOC_TYPES).forEach(k => {
            const btn = g('inv-type-btn-' + k);
            if (!btn) return;
            const active = k === type;
            btn.className = active
                ? 'px-3.5 py-2 rounded-xl bg-emerald-700 text-white font-extrabold text-xs shadow-xs cursor-pointer transition-colors'
                : 'px-3.5 py-2 rounded-xl bg-white border border-slate-300 text-slate-700 hover:border-emerald-600 font-bold text-xs cursor-pointer transition-colors';
        });

        // Show/hide Bayana-specific Seller & Witnesses blocks cleanly
        const sellerBox = g('inv-seller-section');
        const witnessBox = g('inv-witness-section');
        const taxRow = g('inv-tax-rate-wrap');
        if (sellerBox) sellerBox.classList.toggle('hidden', type === 'installment');
        if (witnessBox) witnessBox.classList.toggle('hidden', type !== 'bayana' && type !== 'transfer');
        if (taxRow) taxRow.classList.toggle('hidden', type !== 'commission');

        if (resetDefaults) {
            const cfg = DOC_TYPES[type];
            if (!currentEditingId) {
                sv('inv-number', nextInvoiceNumber(type));
                sv('inv-status', cfg.defaultStatus);
            }
            lineItems = cfg.defaultItems.map(it => ({ desc: it.desc, amount: it.amount }));
            sv('inv-clauses', cfg.defaultClauses.join('\n'));
            if (type === 'bayana') {
                sv('inv-paid-now', 500000);
            } else if (type === 'commission') {
                sv('inv-paid-now', 0);
            } else if (type === 'installment') {
                sv('inv-paid-now', 1525000);
            } else if (type === 'transfer') {
                sv('inv-paid-now', 0);
            }
            renderLineItemsEditor();
        }
        renderPreview();
    }

    function renderLineItemsEditor() {
        const box = g('inv-items-list');
        if (!box) return;
        box.innerHTML = lineItems.map((it, i) => `
            <div class="flex items-center gap-2">
                <input type="text" value="${esc(it.desc)}" oninput="window.AdminInvoiceGen.updateLineItem(${i}, 'desc', this.value)" placeholder="Description (e.g. Token Money / 1% Commission / NDC Fee)" class="flex-1 bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs focus:outline-none focus:border-emerald-600">
                <input type="number" value="${Number(it.amount) || 0}" oninput="window.AdminInvoiceGen.updateLineItem(${i}, 'amount', this.value)" placeholder="PKR" class="w-36 bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-mono text-right focus:outline-none focus:border-emerald-600">
                <button type="button" onclick="window.AdminInvoiceGen.removeLineItem(${i})" title="Remove row" class="p-2 rounded-xl bg-rose-50 border border-rose-200 hover:bg-rose-100 text-rose-600 cursor-pointer"><i class="fa-solid fa-trash-can text-[11px]"></i></button>
            </div>
        `).join('');
    }

    function addLineItem(desc = '', amount = 0) {
        lineItems.push({ desc, amount: Number(amount) || 0 });
        renderLineItemsEditor();
        renderPreview();
    }

    function removeLineItem(idx) {
        if (lineItems.length <= 1) return;
        lineItems.splice(idx, 1);
        renderLineItemsEditor();
        renderPreview();
    }

    function updateLineItem(idx, key, val) {
        if (!lineItems[idx]) return;
        lineItems[idx][key] = key === 'amount' ? (parseFloat(val) || 0) : val;
        if (key === 'amount' && activeDocType === 'bayana' && idx === 0 && lineItems.length === 1) {
            sv('inv-paid-now', lineItems[0].amount);
        }
        renderPreview();
    }

    function applyCommissionPercent(pct) {
        const deal = gn('inv-deal-price');
        if (!deal) {
            alert('Enter Total Agreed Deal Price (PKR) first to auto-calculate brokerage commission.');
            return;
        }
        const comm = Math.round(deal * (Number(pct) / 100));
        lineItems = [{ desc: `Real Estate Agency / Brokerage Commission (${pct}% on ${fmtPKR(deal)})`, amount: comm }];
        renderLineItemsEditor();
        renderPreview();
    }

    function applyFbrWhtPreset(buyerFiler) {
        const deal = gn('inv-deal-price');
        if (!deal) {
            alert('Enter Total Agreed Deal Price (PKR) first to compute FBR 236K / 236C estimates.');
            return;
        }
        // Standard indicative Pakistan Finance Act slab brackets (customizable by admin)
        const rate236K = buyerFiler ? 0.03 : 0.105; // 3% Filer vs 10.5% Non-Filer indicative
        const rate236C = buyerFiler ? 0.03 : 0.06;
        lineItems = [
            { desc: 'Society Transfer & NDC Fee (DHA / Bahria / CDA)', amount: 185000 },
            { desc: 'Membership / Urgent Verification & Documentation Fee', amount: 45000 },
            { desc: `FBR Sec 236K Purchaser Advance Tax (${(rate236K * 100).toFixed(1)}% ${buyerFiler ? 'Filer ATL' : 'Non-Filer'})`, amount: Math.round(deal * rate236K) },
            { desc: `FBR Sec 236C Seller Advance Tax (${(rate236C * 100).toFixed(1)}% ${buyerFiler ? 'Filer ATL' : 'Non-Filer'})`, amount: Math.round(deal * rate236C) },
            { desc: 'Agency Commission & Transfer Facilitation (1%)', amount: Math.round(deal * 0.01) }
        ];
        renderLineItemsEditor();
        renderPreview();
    }

    function populateListingsImport(listings) {
        const sel = g('inv-import-listing');
        if (!sel) return;
        const cur = sel.value;
        sel.innerHTML = '<option value="">— Import Property & Plot Specs from My Listings —</option>' +
            (listings || []).map(p => {
                const sub = [p.plotNumber ? 'Plot #' + p.plotNumber : '', p.area || '', p.price ? fmtPKR(p.price) : ''].filter(Boolean).join(' · ');
                return `<option value="${esc(p.id)}">${esc(p.title || 'Listing')}${sub ? ' (' + esc(sub) + ')' : ''}</option>`;
            }).join('');
        if (cur) sel.value = cur;
    }

    function importFromListing(listingId, listings) {
        const p = (listings || []).find(x => x.id === listingId);
        if (!p) return;
        sv('inv-society', p.area || p.projectName || 'DHA Margalla Enclave');
        sv('inv-plot-no', p.plotNumber || '');
        sv('inv-sector', p.plotSector || p.sector || '');
        sv('inv-street', p.plotStreet || '');
        sv('inv-size', p.size ? `${p.size} ${p.sizeUnit || 'Marla'}` : '');
        sv('inv-dims', p.plotDimensions || '');
        sv('inv-prop-type', p.propertyType || (p.type === 'commercial_plot' ? 'Commercial Plot' : 'Residential Plot'));
        if (p.price) sv('inv-deal-price', Number(p.price));

        if (activeDocType === 'bayana' && p.price) {
            const token = Math.min(1000000, Math.max(200000, Math.round(p.price * 0.05)));
            lineItems = [
                { desc: `Token Money / Bayana against ${p.title || ('Plot ' + (p.plotNumber || ''))}`, amount: token }
            ];
            sv('inv-paid-now', token);
        } else if (activeDocType === 'commission' && p.price) {
            const comm = Math.round(p.price * 0.01);
            lineItems = [
                { desc: `Brokerage Commission (1%) — ${p.title || ('Plot ' + (p.plotNumber || ''))}`, amount: comm }
            ];
            sv('inv-paid-now', 0);
        } else if (activeDocType === 'installment') {
            const dp = Number(p.downPaymentAmount || (p.installments && p.installments.advance) || 0);
            const fee = Number(p.processingFee || 0);
            lineItems = [];
            if (dp) lineItems.push({ desc: 'Down Payment / Booking Installment', amount: dp });
            if (fee) lineItems.push({ desc: 'Processing / File Verification Fee', amount: fee });
            if (!lineItems.length) lineItems.push({ desc: 'Booking / Installment Payment', amount: Number(p.price || 0) });
            sv('inv-paid-now', lineItems.reduce((s, it) => s + (Number(it.amount) || 0), 0));
        }
        renderLineItemsEditor();
        renderPreview();
    }

    function computeTotals() {
        const dealPrice = gn('inv-deal-price');
        const itemsSubtotal = lineItems.reduce((s, it) => s + (Number(it.amount) || 0), 0);
        const taxPct = activeDocType === 'commission' ? gn('inv-tax-pct') : 0;
        const taxAmount = Math.round(itemsSubtotal * (taxPct / 100));
        const discount = gn('inv-discount');
        const grandTotal = Math.max(0, itemsSubtotal + taxAmount - discount);
        const paidNow = gn('inv-paid-now');

        // For Bayana Receipt: remaining balance is Deal Price - Paid Now (if Deal Price > 0)
        // For Commission / Transfer / Installment: balance is Grand Total - Paid Now (or Deal Price - Paid Now if Installment with deal price)
        let balanceDue;
        if (activeDocType === 'bayana' && dealPrice > 0) {
            balanceDue = Math.max(0, dealPrice - paidNow);
        } else if (activeDocType === 'installment' && dealPrice > grandTotal) {
            balanceDue = Math.max(0, dealPrice - paidNow);
        } else {
            balanceDue = Math.max(0, grandTotal - paidNow);
        }
        return { dealPrice, itemsSubtotal, taxPct, taxAmount, discount, grandTotal, paidNow, balanceDue };
    }

    function collectFormData() {
        const totals = computeTotals();
        const agency = getAgencyInfo();
        return {
            id: currentEditingId || '',
            docType: activeDocType,
            invoiceNumber: gv('inv-number') || nextInvoiceNumber(activeDocType),
            issueDate: gv('inv-date') || todayISO(),
            dueDate: gv('inv-due-date') || addDaysISO(30),
            status: gv('inv-status') || 'token_locked',
            agency,
            buyer: {
                name: gv('inv-buyer-name'),
                relation: gv('inv-buyer-father'),
                cnic: gv('inv-buyer-cnic'),
                phone: gv('inv-buyer-phone'),
                address: gv('inv-buyer-address'),
                filer: gv('inv-buyer-filer') || 'Filer (ATL)'
            },
            seller: {
                name: gv('inv-seller-name'),
                relation: gv('inv-seller-father'),
                cnic: gv('inv-seller-cnic'),
                phone: gv('inv-seller-phone'),
                address: gv('inv-seller-address'),
                filer: gv('inv-seller-filer') || 'Filer (ATL)'
            },
            property: {
                society: gv('inv-society'),
                plotNumber: gv('inv-plot-no'),
                sector: gv('inv-sector'),
                street: gv('inv-street'),
                size: gv('inv-size'),
                dims: gv('inv-dims'),
                type: gv('inv-prop-type'),
                fileNo: gv('inv-file-no'),
                category: gv('inv-prop-cat')
            },
            payment: {
                mode: gv('inv-pay-mode') || 'Pay Order / Demand Draft',
                instrumentNo: gv('inv-pay-ref'),
                bankName: gv('inv-pay-bank'),
                instrumentDate: gv('inv-pay-date') || todayISO()
            },
            witnesses: [
                { name: gv('inv-w1-name'), cnic: gv('inv-w1-cnic') },
                { name: gv('inv-w2-name'), cnic: gv('inv-w2-cnic') }
            ],
            items: lineItems.map(it => ({ desc: it.desc, amount: Number(it.amount) || 0 })),
            clauses: gv('inv-clauses').split('\n').map(s => s.trim()).filter(Boolean),
            notes: gv('inv-notes'),
            totals
        };
    }

    function buildDocumentHtml(d, isPrint = false) {
        const cfg = DOC_TYPES[d.docType] || DOC_TYPES.bayana;
        const st = STATUS_BADGES[d.status] || STATUS_BADGES.paid;
        const t = d.totals;
        const logoSrc = isPrint ? new URL('../assets/images/logo.png', window.location.href).href : '../assets/images/logo.png';
        const showSeller = d.docType !== 'installment' && (d.seller.name || d.docType === 'bayana' || d.docType === 'transfer');
        const showWitnesses = d.docType === 'bayana' || d.docType === 'transfer';
        const wordsBasis = (d.docType === 'bayana' && t.paidNow > 0) ? t.paidNow : (t.grandTotal || t.paidNow);
        const wordsLabel = (d.docType === 'bayana') ? 'Token / Bayana Received in Words' : 'Total Amount in Words';

        return `
            <div style="font-family:'Inter',Arial,sans-serif;color:#0F172A;background:#FFFFFF;padding:${isPrint ? '18px 22px' : '22px'};border:${isPrint ? 'none' : '1px solid #CBD5E1'};border-radius:${isPrint ? '0' : '14px'};line-height:1.45;font-size:11.5px;">
                <!-- LETTERHEAD HEADER -->
                <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:14px;padding-bottom:14px;border-bottom:2.5px solid #047857;">
                    <div style="display:flex;align-items:center;gap:12px;">
                        <img src="${logoSrc}" alt="Logo" style="height:48px;width:auto;object-fit:contain;">
                        <div>
                            <div style="font-family:'Outfit','Inter',sans-serif;font-size:20px;font-weight:800;color:#0F172A;letter-spacing:-0.02em;line-height:1.1;">${esc(d.agency.name)}</div>
                            <div style="font-size:10px;font-weight:700;color:#047857;text-transform:uppercase;letter-spacing:0.08em;margin-top:2px;">Authorized Real Estate Consultants &amp; Property Advisors</div>
                            <div style="font-size:10px;color:#475569;margin-top:3px;">${esc(d.agency.address)}</div>
                            <div style="font-size:10px;color:#475569;">Tel/WhatsApp: <strong>${esc(d.agency.phone)}</strong> &bull; ${esc(d.agency.email)}</div>
                            ${(d.agency.ntn || d.agency.dealerReg) ? `<div style="font-size:9.5px;color:#334155;margin-top:2px;">${d.agency.ntn ? `FBR NTN / STRN: <strong>${esc(d.agency.ntn)}</strong>` : ''}${d.agency.ntn && d.agency.dealerReg ? ' &nbsp;|&nbsp; ' : ''}${d.agency.dealerReg ? `Dealer Reg: <strong>${esc(d.agency.dealerReg)}</strong>` : ''}</div>` : ''}
                        </div>
                    </div>
                    <div style="text-align:right;min-width:170px;">
                        <div style="display:inline-block;padding:3px 10px;border-radius:999px;background:${st.bg};border:1.5px solid ${st.border};color:${st.text};font-size:10px;font-weight:800;letter-spacing:0.06em;">${st.label}</div>
                        <div style="font-size:11px;font-weight:800;color:#0F172A;margin-top:6px;font-family:monospace;">#${esc(d.invoiceNumber)}</div>
                        <div style="font-size:10px;color:#475569;margin-top:2px;">Issue Date: <strong>${esc(d.issueDate)}</strong></div>
                        ${d.dueDate ? `<div style="font-size:10px;color:#B45309;">Due / Expiry: <strong>${esc(d.dueDate)}</strong></div>` : ''}
                    </div>
                </div>

                <!-- DOCUMENT TITLE RIBBON -->
                <div style="background:#0F172A;color:#FFFFFF;padding:8px 14px;border-radius:8px;margin-top:12px;display:flex;justify-content:space-between;align-items:center;gap:10px;">
                    <div>
                        <div style="font-family:'Outfit',sans-serif;font-size:13.5px;font-weight:800;letter-spacing:0.04em;">${esc(cfg.title)}</div>
                        <div style="font-size:9.5px;color:#94A3B8;">${esc(cfg.subtitle)}</div>
                    </div>
                    <div style="font-size:10px;font-weight:700;color:#34D399;text-align:right;">Currency: PKR (Rs.)</div>
                </div>

                <!-- PARTIES (PURCHASER / CLIENT & SELLER) -->
                <div style="display:grid;grid-template-columns:${showSeller ? '1fr 1fr' : '1fr'};gap:10px;margin-top:12px;">
                    <div style="background:#F8FAFC;border:1px solid #CBD5E1;border-radius:8px;padding:10px 12px;">
                        <div style="font-size:9.5px;font-weight:800;text-transform:uppercase;color:#047857;letter-spacing:0.06em;margin-bottom:4px;">${d.docType === 'commission' ? 'Billed To (Client / Payer)' : 'Purchaser / Buyer Particulars'}</div>
                        <div style="font-size:12.5px;font-weight:800;color:#0F172A;">${esc(d.buyer.name || '______________________________')}</div>
                        ${d.buyer.relation ? `<div style="font-size:10.5px;color:#334155;">S/o, D/o, W/o: <strong>${esc(d.buyer.relation)}</strong></div>` : ''}
                        <div style="font-size:10.5px;color:#334155;margin-top:2px;">CNIC: <strong style="font-family:monospace;">${esc(d.buyer.cnic || '_____-_______-_')}</strong> &bull; <span style="color:#047857;font-weight:700;">${esc(d.buyer.filer)}</span></div>
                        <div style="font-size:10.5px;color:#334155;">Phone: <strong>${esc(d.buyer.phone || '—')}</strong></div>
                        ${d.buyer.address ? `<div style="font-size:10px;color:#475569;margin-top:2px;">Address: ${esc(d.buyer.address)}</div>` : ''}
                    </div>
                    ${showSeller ? `
                    <div style="background:#F8FAFC;border:1px solid #CBD5E1;border-radius:8px;padding:10px 12px;">
                        <div style="font-size:9.5px;font-weight:800;text-transform:uppercase;color:#334155;letter-spacing:0.06em;margin-bottom:4px;">Seller / Vendor / Allottee Particulars</div>
                        <div style="font-size:12.5px;font-weight:800;color:#0F172A;">${esc(d.seller.name || '______________________________')}</div>
                        ${d.seller.relation ? `<div style="font-size:10.5px;color:#334155;">S/o, D/o, W/o: <strong>${esc(d.seller.relation)}</strong></div>` : ''}
                        <div style="font-size:10.5px;color:#334155;margin-top:2px;">CNIC: <strong style="font-family:monospace;">${esc(d.seller.cnic || '_____-_______-_')}</strong> &bull; <span style="color:#475569;font-weight:700;">${esc(d.seller.filer)}</span></div>
                        <div style="font-size:10.5px;color:#334155;">Phone: <strong>${esc(d.seller.phone || '—')}</strong></div>
                        ${d.seller.address ? `<div style="font-size:10px;color:#475569;margin-top:2px;">Address: ${esc(d.seller.address)}</div>` : ''}
                    </div>` : ''}
                </div>

                <!-- PROPERTY / PLOT PARTICULARS -->
                <div style="margin-top:10px;border:1px solid #CBD5E1;border-radius:8px;overflow:hidden;">
                    <div style="background:#ECFDF5;padding:6px 12px;border-bottom:1px solid #A7F3D0;font-size:10px;font-weight:800;color:#065F46;text-transform:uppercase;letter-spacing:0.06em;">Property &amp; Plot Particulars</div>
                    <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px;padding:9px 12px;background:#FFFFFF;font-size:10.5px;">
                        <div><span style="color:#64748B;font-size:9.5px;display:block;">Society / Project</span><strong>${esc(d.property.society || '—')}</strong></div>
                        <div><span style="color:#64748B;font-size:9.5px;display:block;">Plot / Unit No.</span><strong>${esc(d.property.plotNumber || '—')}</strong></div>
                        <div><span style="color:#64748B;font-size:9.5px;display:block;">Sector / Block</span><strong>${esc(d.property.sector || '—')}</strong></div>
                        <div><span style="color:#64748B;font-size:9.5px;display:block;">Street / Road</span><strong>${esc(d.property.street || '—')}</strong></div>
                        <div><span style="color:#64748B;font-size:9.5px;display:block;">Plot Size</span><strong>${esc(d.property.size || '—')}</strong></div>
                        <div><span style="color:#64748B;font-size:9.5px;display:block;">Dimensions</span><strong>${esc(d.property.dims || '—')}</strong></div>
                        <div><span style="color:#64748B;font-size:9.5px;display:block;">Property Type / Facing</span><strong>${esc([d.property.type, d.property.category].filter(Boolean).join(' · ') || '—')}</strong></div>
                        <div><span style="color:#64748B;font-size:9.5px;display:block;">File / Reg / Membership #</span><strong style="font-family:monospace;">${esc(d.property.fileNo || '—')}</strong></div>
                    </div>
                </div>

                <!-- FINANCIAL BREAKDOWN TABLE -->
                <table style="width:100%;border-collapse:collapse;margin-top:10px;font-size:11px;">
                    <thead>
                        <tr style="background:#F1F5F9;border-top:1.5px solid #94A3B8;border-bottom:1.5px solid #94A3B8;">
                            <th style="text-align:left;padding:7px 10px;font-weight:800;color:#1E293B;width:36px;">#</th>
                            <th style="text-align:left;padding:7px 10px;font-weight:800;color:#1E293B;">Description of Payment / Services</th>
                            <th style="text-align:right;padding:7px 10px;font-weight:800;color:#1E293B;width:155px;">Amount (PKR)</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${t.dealPrice > 0 ? `
                        <tr style="background:#F8FAFC;border-bottom:1px solid #E2E8F0;">
                            <td style="padding:6px 10px;color:#64748B;font-weight:700;">REF</td>
                            <td style="padding:6px 10px;font-weight:700;color:#334155;">Total Agreed Sale / Property Value (${esc(pkrToWords(t.dealPrice))})</td>
                            <td style="padding:6px 10px;text-align:right;font-family:monospace;font-weight:800;color:#0F172A;">${fmtPKR(t.dealPrice)}</td>
                        </tr>` : ''}
                        ${d.items.map((it, idx) => `
                        <tr style="border-bottom:1px solid #E2E8F0;">
                            <td style="padding:7px 10px;color:#64748B;font-weight:700;">${idx + 1}</td>
                            <td style="padding:7px 10px;color:#0F172A;font-weight:600;">${esc(it.desc || 'Item')}</td>
                            <td style="padding:7px 10px;text-align:right;font-family:monospace;font-weight:700;color:#0F172A;">${fmtPKR(it.amount)}</td>
                        </tr>`).join('')}
                    </tbody>
                </table>

                <!-- TOTALS + PAYMENT INSTRUMENT GRID -->
                <div style="display:grid;grid-template-columns:1.15fr 1fr;gap:12px;margin-top:10px;align-items:start;">
                    <div style="background:#F8FAFC;border:1px solid #CBD5E1;border-radius:8px;padding:9px 12px;font-size:10.5px;">
                        <div style="font-size:9.5px;font-weight:800;text-transform:uppercase;color:#334155;letter-spacing:0.06em;margin-bottom:5px;">Payment Instrument / Banking Details</div>
                        <div>Mode: <strong>${esc(d.payment.mode)}</strong></div>
                        <div>Cheque / Pay Order / Txn #: <strong style="font-family:monospace;">${esc(d.payment.instrumentNo || '—')}</strong></div>
                        <div>Bank &amp; Branch: <strong>${esc(d.payment.bankName || '—')}</strong></div>
                        <div>Instrument Date: <strong>${esc(d.payment.instrumentDate || d.issueDate)}</strong></div>
                        ${d.notes ? `<div style="margin-top:6px;padding-top:5px;border-top:1px dashed #CBD5E1;color:#475569;font-size:10px;"><strong>Remarks:</strong> ${esc(d.notes)}</div>` : ''}
                    </div>
                    <div style="border:1.5px solid #CBD5E1;border-radius:8px;overflow:hidden;font-size:11px;">
                        ${(d.docType === 'bayana' && t.dealPrice > 0) ? `
                        <div style="display:flex;justify-content:space-between;padding:6px 11px;border-bottom:1px solid #E2E8F0;">
                            <span style="color:#475569;">Agreed Deal Value</span>
                            <strong style="font-family:monospace;">${fmtPKR(t.dealPrice)}</strong>
                        </div>` : `
                        <div style="display:flex;justify-content:space-between;padding:6px 11px;border-bottom:1px solid #E2E8F0;">
                            <span style="color:#475569;">Subtotal</span>
                            <strong style="font-family:monospace;">${fmtPKR(t.itemsSubtotal)}</strong>
                        </div>`}
                        ${t.taxPct > 0 ? `
                        <div style="display:flex;justify-content:space-between;padding:6px 11px;border-bottom:1px solid #E2E8F0;">
                            <span style="color:#475569;">Services Sales Tax (${t.taxPct}%)</span>
                            <strong style="font-family:monospace;">${fmtPKR(t.taxAmount)}</strong>
                        </div>` : ''}
                        ${t.discount > 0 ? `
                        <div style="display:flex;justify-content:space-between;padding:6px 11px;border-bottom:1px solid #E2E8F0;color:#047857;">
                            <span>Discount / Rebate</span>
                            <strong style="font-family:monospace;">- ${fmtPKR(t.discount)}</strong>
                        </div>` : ''}
                        <div style="display:flex;justify-content:space-between;padding:7px 11px;background:#ECFDF5;border-bottom:1px solid #A7F3D0;color:#065F46;">
                            <span style="font-weight:800;">${d.docType === 'bayana' ? 'Token / Bayana Paid Now' : 'Amount Received / Paid'}</span>
                            <strong style="font-family:monospace;font-size:12.5px;">${fmtPKR(t.paidNow)}</strong>
                        </div>
                        <div style="display:flex;justify-content:space-between;padding:8px 11px;background:#0F172A;color:#FFFFFF;">
                            <span style="font-weight:800;">${d.docType === 'bayana' ? 'Remaining Balance Payable' : 'Net Balance Due'}</span>
                            <strong style="font-family:monospace;font-size:13px;color:#34D399;">${fmtPKR(t.balanceDue)}</strong>
                        </div>
                    </div>
                </div>

                <!-- AMOUNT IN WORDS BAR -->
                <div style="margin-top:9px;padding:7px 12px;border-radius:8px;background:#FFFBEB;border:1px solid #FDE68A;font-size:10.5px;color:#78350F;">
                    <strong>${wordsLabel}:</strong> <span style="font-weight:700;text-transform:capitalize;">${esc(pkrToWords(wordsBasis))}</span>
                </div>

                <!-- TERMS & CONDITIONS -->
                ${d.clauses.length ? `
                <div style="margin-top:10px;padding:8px 12px;border:1px solid #E2E8F0;border-radius:8px;background:#FAFAFA;">
                    <div style="font-size:9.5px;font-weight:800;text-transform:uppercase;color:#334155;letter-spacing:0.06em;margin-bottom:4px;">Terms, Default Clauses &amp; Declaration</div>
                    <ol style="margin:0;padding-left:16px;font-size:9.8px;color:#334155;line-height:1.45;">
                        ${d.clauses.map(cl => `<li style="margin-bottom:2px;">${esc(cl)}</li>`).join('')}
                    </ol>
                </div>` : ''}

                <!-- SIGNATURES & WITNESSES -->
                <div style="display:grid;grid-template-columns:${showSeller ? '1fr 1fr 1fr' : '1fr 1fr'};gap:16px;margin-top:26px;padding-top:6px;text-align:center;font-size:10px;color:#334155;">
                    <div>
                        <div style="border-top:1.2px solid #334155;padding-top:4px;font-weight:800;">${d.docType === 'commission' ? 'Client / Payer Signature' : 'Purchaser / Buyer Signature'}</div>
                        <div style="font-size:9px;color:#64748B;">${esc(d.buyer.name || 'Name & Thumb Impression')}</div>
                    </div>
                    ${showSeller ? `
                    <div>
                        <div style="border-top:1.2px solid #334155;padding-top:4px;font-weight:800;">Seller / Allottee Signature</div>
                        <div style="font-size:9px;color:#64748B;">${esc(d.seller.name || 'Name & Thumb Impression')}</div>
                    </div>` : ''}
                    <div>
                        <div style="border-top:1.2px solid #047857;padding-top:4px;font-weight:800;color:#047857;">Authorized Consultant &amp; Stamp</div>
                        <div style="font-size:9px;color:#64748B;">${esc(d.agency.name)}</div>
                    </div>
                </div>

                ${showWitnesses ? `
                <div style="display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-top:14px;padding-top:10px;border-top:1px dashed #CBD5E1;font-size:10px;color:#334155;">
                    <div>
                        <strong>Witness 1:</strong> ${esc(d.witnesses[0].name || '______________________')}
                        &nbsp;&bull;&nbsp; CNIC: <span style="font-family:monospace;">${esc(d.witnesses[0].cnic || '_____-_______-_')}</span>
                        &nbsp;&bull;&nbsp; Sig: __________
                    </div>
                    <div>
                        <strong>Witness 2:</strong> ${esc(d.witnesses[1].name || '______________________')}
                        &nbsp;&bull;&nbsp; CNIC: <span style="font-family:monospace;">${esc(d.witnesses[1].cnic || '_____-_______-_')}</span>
                        &nbsp;&bull;&nbsp; Sig: __________
                    </div>
                </div>` : ''}

                <div style="margin-top:12px;padding-top:6px;border-top:1px solid #E2E8F0;display:flex;justify-content:space-between;font-size:9px;color:#94A3B8;">
                    <span>Generated via ${esc(d.agency.name)} Digital Property Desk</span>
                    <span>Doc Ref: ${esc(d.invoiceNumber)} &bull; Islamabad, Pakistan</span>
                </div>
            </div>
        `;
    }

    function renderPreview() {
        const box = g('inv-live-preview');
        if (!box) return;
        // Keep single Bayana line item automatically synced with #inv-paid-now
        if (activeDocType === 'bayana' && lineItems.length === 1 && /bayana|token/i.test(lineItems[0].desc || '')) {
            const pNow = gn('inv-paid-now');
            if (pNow !== Number(lineItems[0].amount)) {
                lineItems[0].amount = pNow;
                const amtInput = document.querySelector('#inv-items-list input[type="number"]');
                if (amtInput && document.activeElement !== amtInput) amtInput.value = pNow;
            }
        }
        const d = collectFormData();
        box.innerHTML = buildDocumentHtml(d, false);
        const wordsEl = g('inv-words-preview');
        if (wordsEl) {
            const basis = (d.docType === 'bayana' && d.totals.paidNow > 0) ? d.totals.paidNow : d.totals.grandTotal;
            wordsEl.textContent = pkrToWords(basis);
        }
    }

    function printA4Pdf() {
        const d = collectFormData();
        const html = buildDocumentHtml(d, true);
        const w = window.open('', '_blank', 'width=900,height=1120');
        if (!w) {
            alert('Please allow pop-ups in your browser to open the A4 PDF print view.');
            return;
        }
        w.document.open();
        w.document.write(`<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <title>${esc(d.invoiceNumber)} — ${esc(d.agency.name)}</title>
    <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=Outfit:wght@700;800&display=swap" rel="stylesheet">
    <style>
        @page { size: A4 portrait; margin: 9mm; }
        body { margin: 0; padding: 0; background: #FFFFFF; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
        .sheet { max-width: 794px; margin: 0 auto; }
        @media screen {
            body { background: #E2E8F0; padding: 20px; }
            .sheet { background: #FFF; box-shadow: 0 10px 30px rgba(0,0,0,0.18); border-radius: 6px; overflow: hidden; }
            .print-bar { max-width: 794px; margin: 0 auto 14px; display: flex; justify-content: space-between; align-items: center; font-family: Inter, sans-serif; }
            .print-btn { background: #047857; color: #fff; border: 0; padding: 10px 18px; border-radius: 10px; font-weight: 800; font-size: 13px; cursor: pointer; }
        }
        @media print { .print-bar { display: none !important; } }
    </style>
</head>
<body>
    <div class="print-bar">
        <span style="font-size:12px;font-weight:700;color:#334155;">A4 Print / Save as PDF Preview — ${esc(d.invoiceNumber)}</span>
        <button class="print-btn" onclick="window.print()">Print / Save Official A4 PDF</button>
    </div>
    <div class="sheet">${html}</div>
    <script>setTimeout(() => { window.focus(); window.print(); }, 550);</script>
</body>
</html>`);
        w.document.close();
    }

    async function copyWhatsAppSummary() {
        const d = collectFormData();
        const cfg = DOC_TYPES[d.docType] || DOC_TYPES.bayana;
        const propLine = [d.property.society, d.property.plotNumber ? 'Plot #' + d.property.plotNumber : '', d.property.sector, d.property.size].filter(Boolean).join(' • ');
        const msg = [
            `*${d.agency.name.toUpperCase()}*`,
            `*${cfg.title}* (#${d.invoiceNumber})`,
            `Date: ${d.issueDate}` + (d.dueDate ? ` | Due: ${d.dueDate}` : ''),
            `Buyer/Client: ${d.buyer.name || '—'}` + (d.buyer.cnic ? ` (CNIC: ${d.buyer.cnic})` : ''),
            d.seller.name ? `Seller: ${d.seller.name}` : '',
            `Property: ${propLine || '—'}`,
            d.totals.dealPrice ? `Agreed Price: ${fmtPKR(d.totals.dealPrice)}` : '',
            `Paid Now: *${fmtPKR(d.totals.paidNow)}* (${d.payment.mode}${d.payment.instrumentNo ? ' #' + d.payment.instrumentNo : ''})`,
            `Balance Due: *${fmtPKR(d.totals.balanceDue)}*`,
            `In Words: ${pkrToWords(d.totals.paidNow || d.totals.grandTotal)}`,
            `Contact: ${d.agency.phone}`
        ].filter(Boolean).join('\n');

        try {
            await navigator.clipboard.writeText(msg);
            const btn = g('inv-wa-copy-btn');
            if (btn) {
                const orig = btn.innerHTML;
                btn.innerHTML = '<i class="fa-solid fa-check"></i> Copied for WhatsApp!';
                setTimeout(() => { btn.innerHTML = orig; }, 2000);
            }
        } catch (e) {
            prompt('Copy WhatsApp receipt summary:', msg);
        }
    }

    async function saveToFirestore() {
        if (typeof window.requireAdminSession === 'function' && !window.requireAdminSession()) return;
        const d = collectFormData();
        if (!d.buyer.name) {
            alert('Please enter Buyer / Client Name before saving to Firestore.');
            return;
        }
        const btn = g('inv-save-btn');
        if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Saving…'; }
        try {
            const res = await window.KaghanDB.saveInvoice(d);
            currentEditingId = res.id;
            await loadSavedInvoices();
            const msg = g('inv-saved-msg');
            if (msg) {
                msg.classList.remove('hidden');
                setTimeout(() => msg.classList.add('hidden'), 2600);
            }
        } catch (err) {
            alert('Failed saving invoice to Firestore: ' + (err.message || err));
        } finally {
            if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fa-solid fa-floppy-disk"></i> Save to History'; }
        }
    }

    function resetNewInvoice() {
        currentEditingId = '';
        sv('inv-date', todayISO());
        sv('inv-due-date', addDaysISO(30));
        sv('inv-pay-date', todayISO());
        ['inv-buyer-name', 'inv-buyer-father', 'inv-buyer-cnic', 'inv-buyer-phone', 'inv-buyer-address',
         'inv-seller-name', 'inv-seller-father', 'inv-seller-cnic', 'inv-seller-phone', 'inv-seller-address',
         'inv-plot-no', 'inv-sector', 'inv-street', 'inv-size', 'inv-dims', 'inv-file-no', 'inv-prop-cat',
         'inv-pay-ref', 'inv-pay-bank', 'inv-w1-name', 'inv-w1-cnic', 'inv-w2-name', 'inv-w2-cnic', 'inv-notes', 'inv-import-listing'].forEach(id => sv(id, ''));
        sv('inv-deal-price', '');
        sv('inv-discount', 0);
        sv('inv-tax-pct', 0);
        setDocType(activeDocType, true);
    }

    function loadInvoiceForEdit(id) {
        const inv = cachedInvoices.find(x => x.id === id);
        if (!inv) return;
        currentEditingId = inv.id;
        setDocType(inv.docType || 'bayana', false);
        sv('inv-number', inv.invoiceNumber || '');
        sv('inv-date', inv.issueDate || todayISO());
        sv('inv-due-date', inv.dueDate || '');
        sv('inv-status', inv.status || 'paid');

        const a = inv.agency || {};
        if (a.name) sv('inv-agency-name', a.name);
        if (a.phone) sv('inv-agency-phone', a.phone);
        if (a.email) sv('inv-agency-email', a.email);
        if (a.address) sv('inv-agency-address', a.address);
        if (a.ntn) sv('inv-agency-ntn', a.ntn);
        if (a.dealerReg) sv('inv-agency-reg', a.dealerReg);

        const b = inv.buyer || {};
        sv('inv-buyer-name', b.name); sv('inv-buyer-father', b.relation); sv('inv-buyer-cnic', b.cnic);
        sv('inv-buyer-phone', b.phone); sv('inv-buyer-address', b.address); sv('inv-buyer-filer', b.filer || 'Filer (ATL)');

        const s = inv.seller || {};
        sv('inv-seller-name', s.name); sv('inv-seller-father', s.relation); sv('inv-seller-cnic', s.cnic);
        sv('inv-seller-phone', s.phone); sv('inv-seller-address', s.address); sv('inv-seller-filer', s.filer || 'Filer (ATL)');

        const p = inv.property || {};
        sv('inv-society', p.society); sv('inv-plot-no', p.plotNumber); sv('inv-sector', p.sector);
        sv('inv-street', p.street); sv('inv-size', p.size); sv('inv-dims', p.dims);
        sv('inv-prop-type', p.type || 'Residential Plot'); sv('inv-file-no', p.fileNo); sv('inv-prop-cat', p.category);

        const pay = inv.payment || {};
        sv('inv-pay-mode', pay.mode || 'Pay Order / Demand Draft');
        sv('inv-pay-ref', pay.instrumentNo); sv('inv-pay-bank', pay.bankName); sv('inv-pay-date', pay.instrumentDate);

        const ws = inv.witnesses || [{}, {}];
        sv('inv-w1-name', (ws[0] && ws[0].name) || ''); sv('inv-w1-cnic', (ws[0] && ws[0].cnic) || '');
        sv('inv-w2-name', (ws[1] && ws[1].name) || ''); sv('inv-w2-cnic', (ws[1] && ws[1].cnic) || '');

        const tot = inv.totals || {};
        sv('inv-deal-price', tot.dealPrice || '');
        sv('inv-tax-pct', tot.taxPct || 0);
        sv('inv-discount', tot.discount || 0);
        sv('inv-paid-now', tot.paidNow || 0);
        sv('inv-clauses', (inv.clauses || []).join('\n'));
        sv('inv-notes', inv.notes || '');

        lineItems = Array.isArray(inv.items) && inv.items.length ? inv.items.map(it => ({ ...it })) : [{ desc: '', amount: 0 }];
        renderLineItemsEditor();
        renderPreview();
        window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    async function deleteSavedInvoice(id) {
        if (typeof window.requireAdminSession === 'function' && !window.requireAdminSession()) return;
        if (!confirm('Delete this saved invoice/receipt from Firestore?')) return;
        await window.KaghanDB.deleteInvoice(id);
        if (currentEditingId === id) currentEditingId = '';
        await loadSavedInvoices();
    }

    function renderSavedInvoicesTable() {
        const box = g('inv-history-list');
        const cntEl = g('inv-history-count');
        if (!box) return;
        if (cntEl) cntEl.textContent = `${cachedInvoices.length} Saved`;
        if (!cachedInvoices.length) {
            box.innerHTML = '<div class="p-6 text-center text-slate-400 text-xs">No invoices or Bayana receipts saved in Firestore yet. Fill the form above and click <strong>Save to History</strong>.</div>';
            return;
        }
        box.innerHTML = cachedInvoices.map(inv => {
            const cfg = DOC_TYPES[inv.docType] || DOC_TYPES.bayana;
            const st = STATUS_BADGES[inv.status] || STATUS_BADGES.paid;
            const p = inv.property || {};
            const t = inv.totals || {};
            return `
                <div class="px-4 py-3 flex flex-wrap items-center justify-between gap-3 hover:bg-slate-50 text-xs">
                    <div class="min-w-0 flex-1">
                        <div class="flex flex-wrap items-center gap-2">
                            <span class="font-mono font-extrabold text-slate-900">${esc(inv.invoiceNumber)}</span>
                            <span class="px-2 py-0.5 rounded-full text-[10px] font-extrabold" style="background:${st.bg};border:1px solid ${st.border};color:${st.text};">${st.label}</span>
                            <span class="text-[10.5px] font-bold text-slate-500">${esc(cfg.title)}</span>
                        </div>
                        <div class="text-[11px] text-slate-600 mt-0.5 truncate">
                            <strong>${esc((inv.buyer && inv.buyer.name) || 'Client')}</strong>
                            ${p.society ? ' · ' + esc(p.society) : ''}${p.plotNumber ? ' Plot #' + esc(p.plotNumber) : ''}${inv.issueDate ? ' · ' + esc(inv.issueDate) : ''}
                        </div>
                    </div>
                    <div class="flex items-center gap-2 shrink-0">
                        <div class="text-right mr-1">
                            <div class="font-extrabold text-emerald-700 font-mono">${fmtPKR(t.paidNow || t.grandTotal || 0)}</div>
                            ${t.balanceDue > 0 ? `<div class="text-[10px] text-amber-700 font-mono">Bal: ${fmtPKR(t.balanceDue)}</div>` : ''}
                        </div>
                        <button type="button" onclick="window.AdminInvoiceGen.loadInvoiceForEdit('${esc(inv.id)}')" class="px-2.5 py-1.5 rounded-lg bg-slate-100 border border-slate-300 hover:bg-emerald-50 hover:border-emerald-400 font-bold text-slate-700 cursor-pointer">Load / Print</button>
                        <button type="button" onclick="window.AdminInvoiceGen.deleteSavedInvoice('${esc(inv.id)}')" class="p-1.5 rounded-lg bg-rose-50 border border-rose-200 hover:bg-rose-100 text-rose-600 cursor-pointer" title="Delete"><i class="fa-solid fa-trash-can"></i></button>
                    </div>
                </div>
            `;
        }).join('');
    }

    async function loadSavedInvoices() {
        if (!window.KaghanDB || !window.KaghanDB.getInvoices) return;
        cachedInvoices = await window.KaghanDB.getInvoices();
        renderSavedInvoicesTable();
    }

    async function init(opts = {}) {
        const settings = opts.settings || {};
        const listings = opts.listings || [];
        populateListingsImport(listings);

        if (!mounted) {
            mounted = true;
            const c = settings.contact || {};
            sv('inv-agency-name', settings.siteName || 'Kaghan Properties');
            sv('inv-agency-phone', c.phone || settings.phone || '+92 300 5551234');
            sv('inv-agency-email', c.email || settings.email || 'info@kaghanproperties.com');
            sv('inv-agency-address', c.address || settings.address || 'Islamabad • DHA Margalla Enclave & CDA Zone IV');
            sv('inv-date', todayISO());
            sv('inv-due-date', addDaysISO(30));
            sv('inv-pay-date', todayISO());
            sv('inv-society', 'DHA Margalla Enclave');
            sv('inv-prop-type', 'Residential Plot');

            await loadSavedInvoices();
            setDocType('bayana', true);
        } else {
            await loadSavedInvoices();
            renderPreview();
        }
    }

    window.AdminInvoiceGen = {
        init,
        setDocType,
        addLineItem,
        removeLineItem,
        updateLineItem,
        applyCommissionPercent,
        applyFbrWhtPreset,
        importFromListing,
        renderPreview,
        printA4Pdf,
        copyWhatsAppSummary,
        saveToFirestore,
        resetNewInvoice,
        loadInvoiceForEdit,
        deleteSavedInvoice,
        pkrToWords
    };
})();
