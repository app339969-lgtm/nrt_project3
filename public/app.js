/* NR Mart 2024 Executive Dashboard Engine */
(() => {
  const MONTHS_TH = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
  const DAYS_TH = ['จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.', 'อา.'];
  const TAB_TITLES = {
    overview: 'ภาพรวมผู้บริหาร (Overview)',
    branches: 'สาขา & ช่องทาง (Q1, Q4)',
    seasonality: 'ฤดูกาล & ส่วนลด (Q2, Q3)',
    customers: 'ลูกค้า & RFM (Q5)',
    eda: 'สำรวจข้อมูลเชิงลึก (EDA)',
    quality: 'คุณภาพข้อมูล 4 มิติ & ประสิทธิภาพ'
  };
  const PALETTE = ['#4f46e5', '#059669', '#0ea5e9', '#f59e0b', '#ec4899', '#8b5cf6'];

  let RAW = null;
  let CURRENT_TAB = 'overview';
  let CHARTS = {};
  let TELEMETRY = { loadMs: 0, filterMs: 0, chartCount: 14 };
  let LAST_FILTERED = { orders: [], items: [] };
  let SORT_B = { col: 'sales', dir: -1 };
  let SORT_P = { col: 'sales', dir: -1 };

  const $ = (id) => document.getElementById(id);
  const fmtMoney = (n) => '฿' + Number(n || 0).toLocaleString('th-TH', { minimumFractionDigits: 0, maximumFractionDigits: 0 });
  const fmtMoney2 = (n) => '฿' + Number(n || 0).toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const fmtNum = (n) => Number(n || 0).toLocaleString('th-TH');
  const fmtPct = (n) => Number(n || 0).toFixed(1) + '%';

  function refreshIcons() {
    if (window.lucide) window.lucide.createIcons();
  }

  function showToast(msg) {
    const box = $('toast-container');
    if (!box) return;
    const el = document.createElement('div');
    el.className = 'toast';
    el.innerHTML = `<span class="toast-dot"></span><span>${msg}</span>`;
    box.appendChild(el);
    setTimeout(() => el.remove(), 2600);
  }

  function animateKpiValues() {
    document.querySelectorAll('.kpi-val[data-target]').forEach((el) => {
      const target = Number(el.dataset.target);
      const kind = el.dataset.fmt || 'money';
      const t0 = performance.now();
      const dur = 360;
      const step = (now) => {
        const p = Math.min(1, (now - t0) / dur);
        const eased = 1 - Math.pow(1 - p, 3);
        const val = target * eased;
        if (kind === 'money') el.textContent = fmtMoney(val);
        else if (kind === 'money2') el.textContent = fmtMoney2(val);
        else if (kind === 'pct') el.textContent = fmtPct(val);
        else el.textContent = fmtNum(Math.round(val));
        if (p < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });
  }

  function renderFilterChips() {
    const wrap = $('active-filter-chips');
    if (!wrap) return;
    const chips = [];
    const ms = Number($('f-month-start').value);
    const me = Number($('f-month-end').value);
    if (ms !== 1 || me !== 12) {
      chips.push({ label: `เดือน: ${MONTHS_TH[ms - 1]}–${MONTHS_TH[me - 1]}`, clear: () => { $('f-month-start').value = '1'; $('f-month-end').value = '12'; } });
    }
    if ($('f-branch').value !== 'all') {
      const b = RAW.branches[Number($('f-branch').value)];
      chips.push({ label: `สาขา: ${b.name}`, clear: () => { $('f-branch').value = 'all'; } });
    }
    if ($('f-channel').value !== 'all') {
      const c = RAW.channels[Number($('f-channel').value)];
      chips.push({ label: `ช่องทาง: ${c}`, clear: () => { $('f-channel').value = 'all'; } });
    }
    if ($('f-category').value !== 'all') {
      const cat = RAW.categories[Number($('f-category').value)];
      chips.push({ label: `หมวด: ${cat}`, clear: () => { $('f-category').value = 'all'; } });
    }
    if ($('f-member').value !== 'all') {
      const mLbl = $('f-member').value === 'member' ? 'สมาชิก' : 'Walk-in';
      chips.push({ label: `ลูกค้า: ${mLbl}`, clear: () => { $('f-member').value = 'all'; } });
    }
    if ($('f-search').value.trim() !== '') {
      chips.push({ label: `ค้นหา: "${$('f-search').value.trim()}"`, clear: () => { $('f-search').value = ''; } });
    }
    wrap.innerHTML = chips.map((c, idx) => `<span class="filter-chip">${c.label} <button type="button" data-chip="${idx}" aria-label="ลบตัวกรอง">×</button></span>`).join('');
    wrap.querySelectorAll('button[data-chip]').forEach((btn) => {
      btn.addEventListener('click', () => {
        chips[Number(btn.dataset.chip)].clear();
        renderAll();
      });
    });
  }

  /* ==================== LOGIN & AUTH ==================== */
  function initAuth() {
    const loginScreen = $('login-screen');
    const appShell = $('app-shell');
    const loginErr = $('login-error');

    const enterApp = () => {
      sessionStorage.setItem('nrmart_auth', '1');
      loginScreen.classList.add('hidden');
      appShell.classList.remove('hidden');
      if (!RAW) loadDashboardData();
      else renderAll();
    };

    if (sessionStorage.getItem('nrmart_auth') === '1') {
      enterApp();
    }

    $('login-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const u = $('login-user').value.trim();
      const p = $('login-pass').value;
      if (u === 'judge@nrmart.co.th' && p === 'NRMart2024!') {
        loginErr.classList.add('hidden');
        enterApp();
      } else {
        loginErr.classList.remove('hidden');
      }
    });

    $('btn-quick-login').addEventListener('click', () => {
      $('login-user').value = 'judge@nrmart.co.th';
      $('login-pass').value = 'NRMart2024!';
      loginErr.classList.add('hidden');
      enterApp();
    });

    $('btn-logout').addEventListener('click', () => {
      sessionStorage.removeItem('nrmart_auth');
      appShell.classList.add('hidden');
      loginScreen.classList.remove('hidden');
    });
  }

  /* ==================== UI STATES ==================== */
  function setUIState(state, errMsg) {
    $('state-loading').classList.toggle('hidden', state !== 'loading');
    $('state-empty').classList.toggle('hidden', state !== 'empty');
    $('state-error').classList.toggle('hidden', state !== 'error');
    $('dashboard-content').classList.toggle('hidden', state !== 'ready');
    if (errMsg) $('error-message').textContent = errMsg;
    if (state === 'ready') {
      setTimeout(() => Object.values(CHARTS).forEach((c) => c && c.resize()), 50);
    }
  }

  /* ==================== DATA LOAD ==================== */
  async function loadDashboardData() {
    setUIState('loading');
    const t0 = performance.now();
    try {
      const res = await fetch('/data/dashboard_data.json');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      RAW = await res.json();
      TELEMETRY.loadMs = Math.round(performance.now() - t0);
      populateFilters();
      setUIState('ready');
      renderAll();
    } catch (err) {
      setUIState('error', `ไม่สามารถโหลดข้อมูลได้ (${err.message})`);
    }
  }

  function populateFilters() {
    const ms = $('f-month-start');
    const me = $('f-month-end');
    ms.innerHTML = '';
    me.innerHTML = '';
    MONTHS_TH.forEach((m, i) => {
      ms.add(new Option(`${m} 2024`, String(i + 1)));
      me.add(new Option(`${m} 2024`, String(i + 1)));
    });
    ms.value = '1';
    me.value = '12';

    const fb = $('f-branch');
    fb.innerHTML = '<option value="all">ทุกสาขา (5 แห่ง)</option>';
    RAW.branches.forEach((b, i) => fb.add(new Option(`${b.code} · ${b.name}`, String(i))));

    const fc = $('f-channel');
    fc.innerHTML = '<option value="all">ทุกช่องทาง</option>';
    RAW.channels.forEach((c, i) => fc.add(new Option(c, String(i))));

    const fcat = $('f-category');
    fcat.innerHTML = '<option value="all">ทุกหมวด (6 หมวด)</option>';
    RAW.categories.forEach((c, i) => fcat.add(new Option(c, String(i))));
  }

  /* ==================== FILTER ENGINE (<10ms) ==================== */
  function getFilteredData() {
    const t0 = performance.now();
    let mStart = Number($('f-month-start').value);
    let mEnd = Number($('f-month-end').value);
    if (mStart > mEnd) [mStart, mEnd] = [mEnd, mStart];

    const branchVal = $('f-branch').value;
    const chanVal = $('f-channel').value;
    const catVal = $('f-category').value;
    const memVal = $('f-member').value;
    const q = $('f-search').value.trim().toLowerCase();

    const prodMatch = new Uint8Array(RAW.products.length);
    let hasProdFilter = catVal !== 'all' || q !== '';
    RAW.products.forEach((p, idx) => {
      const catOk = catVal === 'all' || String(p.catIdx) === catVal;
      const qOk = q === '' || p.name.toLowerCase().includes(q) || p.id.toLowerCase().includes(q) || p.category.toLowerCase().includes(q);
      prodMatch[idx] = catOk && qOk ? 1 : 0;
    });

    const orderPassHeader = new Uint8Array(RAW.orders.length);
    for (let i = 0; i < RAW.orders.length; i++) {
      const o = RAW.orders[i];
      if (o[1] < mStart || o[1] > mEnd) continue;
      if (branchVal !== 'all' && String(o[4]) !== branchVal) continue;
      if (chanVal !== 'all' && String(o[5]) !== chanVal) continue;
      if (memVal === 'member' && o[8] !== 1) continue;
      if (memVal === 'non_member' && o[8] !== 0) continue;
      orderPassHeader[i] = 1;
    }

    const filteredItems = [];
    const orderAgg = new Map(); // oIdx -> {sales, profit, qty}

    for (let i = 0; i < RAW.items.length; i++) {
      const it = RAW.items[i];
      const oIdx = it[0];
      if (!orderPassHeader[oIdx]) continue;
      if (hasProdFilter && !prodMatch[it[1]]) continue;
      filteredItems.push(it);
      let agg = orderAgg.get(oIdx);
      if (!agg) {
        agg = { sales: 0, profit: 0, qty: 0 };
        orderAgg.set(oIdx, agg);
      }
      agg.sales += it[3];
      agg.profit += it[4];
      agg.qty += it[2];
    }

    const filteredOrders = [];
    orderAgg.forEach((agg, oIdx) => {
      const o = RAW.orders[oIdx];
      filteredOrders.push({
        idx: oIdx,
        id: o[0],
        month: o[1],
        dow: o[2],
        hour: o[3],
        branchIdx: o[4],
        chanIdx: o[5],
        payIdx: o[6],
        disc: o[7],
        isMember: o[8],
        tierIdx: o[9],
        sales: agg.sales,
        profit: agg.profit,
        qty: agg.qty,
      });
    });

    TELEMETRY.filterMs = Math.max(1, Math.round(performance.now() - t0));
    $('perf-text').textContent = `โหลด ${TELEMETRY.loadMs}ms · กรอง ${TELEMETRY.filterMs}ms`;
    $('filter-summary').textContent = `แสดง ${fmtNum(filteredOrders.length)} บิล · ${fmtNum(filteredItems.length)} รายการสินค้า`;
    renderFilterChips();

    LAST_FILTERED = { orders: filteredOrders, items: filteredItems };
    return LAST_FILTERED;
  }

  /* ==================== ECHARTS HELPERS ==================== */
  function getChart(id) {
    const el = $(id);
    if (!el || !window.echarts) return null;
    if (!CHARTS[id]) {
      const inst = window.echarts.init(el);
      const origSetOption = inst.setOption.bind(inst);
      inst.setOption = (opt, notMerge = true) => origSetOption(opt, notMerge);
      CHARTS[id] = inst;
    }
    return CHARTS[id];
  }

  function chartColors() {
    const dark = document.documentElement.getAttribute('data-theme') === 'dark';
    return {
      dark,
      text: dark ? '#cbd5e1' : '#475569',
      title: dark ? '#f8fafc' : '#0f172a',
      grid: dark ? '#263148' : '#e2e8f0',
      tooltipBg: dark ? '#111827' : '#ffffff',
      tooltipBorder: dark ? '#334155' : '#cbd5e1',
      palette: dark
        ? ['#818cf8', '#34d399', '#38bdf8', '#fbbf24', '#f472b6', '#a78bfa']
        : PALETTE,
      glow: (color, blur = 14) => (dark
        ? { shadowBlur: blur, shadowColor: color }
        : { shadowBlur: 0, shadowColor: 'transparent' }),
    };
  }

  /* ==================== RENDER ALL ==================== */
  function renderAll() {
    if (!RAW) return;
    const { orders, items } = getFilteredData();
    if (orders.length === 0) {
      setUIState('empty');
      return;
    }
    setUIState('ready');

    if (CURRENT_TAB === 'overview') renderOverview(orders, items);
    if (CURRENT_TAB === 'branches') renderBranchesTab(orders, items);
    if (CURRENT_TAB === 'seasonality') renderSeasonalityTab(orders, items);
    if (CURRENT_TAB === 'customers') renderCustomersTab(orders);
    if (CURRENT_TAB === 'eda') renderEDATab();
    if (CURRENT_TAB === 'quality') renderQualityTab();
    refreshIcons();
  }

  function svgSparkline(vals, color = '#4f46e5', idSuffix = '1') {
    const clean = vals.map((v) => Number(v) || 0);
    const mn = Math.min(...clean);
    const mx = Math.max(...clean);
    const span = mx - mn || 1;
    const w = 180, h = 32, pad = 3;
    const pts = clean.map((v, i) => {
      const x = (i / Math.max(1, clean.length - 1)) * w;
      const y = h - pad - ((v - mn) / span) * (h - pad * 2);
      return [x.toFixed(1), y.toFixed(1)];
    });
    const linePath = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p[0]},${p[1]}`).join(' ');
    const areaPath = `${linePath} L${w},${h} L0,${h} Z`;
    const gradId = `spk-${idSuffix}`;
    return `<svg class="kpi-spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none">
      <defs>
        <linearGradient id="${gradId}" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="${color}" stop-opacity="0.28"/>
          <stop offset="100%" stop-color="${color}" stop-opacity="0.0"/>
        </linearGradient>
      </defs>
      <path d="${areaPath}" fill="url(#${gradId})"/>
      <path class="kpi-spark-line" pathLength="100" d="${linePath}" fill="none" stroke="currentColor" style="color:${color}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>`;
  }

  /* ==================== TAB 1: OVERVIEW ==================== */
  function renderOverview(orders, items) {
    let totalSales = 0, totalProfit = 0, totalQty = 0, memOrders = 0;
    const mSales = Array(12).fill(0), mProfit = Array(12).fill(0), mOrders = Array(12).fill(0), mMem = Array(12).fill(0);
    orders.forEach((o) => {
      totalSales += o.sales;
      totalProfit += o.profit;
      totalQty += o.qty;
      const mi = o.month - 1;
      mSales[mi] += o.sales;
      mProfit[mi] += o.profit;
      mOrders[mi]++;
      if (o.isMember) { memOrders++; mMem[mi]++; }
    });
    const margin = totalSales > 0 ? (totalProfit / totalSales) * 100 : 0;
    const aov = orders.length > 0 ? totalSales / orders.length : 0;
    const memPct = orders.length > 0 ? (memOrders / orders.length) * 100 : 0;
    const mMargin = mSales.map((s, i) => s > 0 ? (mProfit[i] / s) * 100 : 0);
    const mAov = mSales.map((s, i) => mOrders[i] > 0 ? s / mOrders[i] : 0);
    const mMemPct = mOrders.map((c, i) => c > 0 ? (mMem[i] / c) * 100 : 0);

    $('kpi-grid').innerHTML = `
      <div class="kpi-card kpi-0">
        <div class="kpi-top"><span class="kpi-label">ยอดขายสุทธิ (Net Sales)</span><div class="kpi-icon"><i data-lucide="banknote"></i></div></div>
        <div class="kpi-val" data-target="${totalSales.toFixed(2)}" data-fmt="money">${fmtMoney(totalSales)}</div>
        <div class="kpi-sub">จาก ${fmtNum(orders.length)} คำสั่งซื้อ (${fmtNum(items.length)} รายการ)</div>
        ${svgSparkline(mSales, '#4f46e5', 'sales')}
      </div>
      <div class="kpi-card kpi-1">
        <div class="kpi-top"><span class="kpi-label">กำไรขั้นต้น (Gross Profit)</span><div class="kpi-icon"><i data-lucide="trending-up"></i></div></div>
        <div class="kpi-val" data-target="${totalProfit.toFixed(2)}" data-fmt="money">${fmtMoney(totalProfit)}</div>
        <div class="kpi-sub">อัตรากำไรขั้นต้นเฉลี่ย ${fmtPct(margin)}</div>
        ${svgSparkline(mProfit, '#059669', 'profit')}
      </div>
      <div class="kpi-card kpi-2">
        <div class="kpi-top"><span class="kpi-label">อัตรากำไรขั้นต้น (Margin)</span><div class="kpi-icon"><i data-lucide="percent"></i></div></div>
        <div class="kpi-val" data-target="${margin.toFixed(2)}" data-fmt="pct">${fmtPct(margin)}</div>
        <div class="kpi-sub">หลังหักส่วนลดและต้นทุนสินค้า</div>
        ${svgSparkline(mMargin, '#0284c7', 'margin')}
      </div>
      <div class="kpi-card kpi-3">
        <div class="kpi-top"><span class="kpi-label">ยอดเฉลี่ยต่อบิล (AOV)</span><div class="kpi-icon"><i data-lucide="shopping-bag"></i></div></div>
        <div class="kpi-val" data-target="${aov.toFixed(2)}" data-fmt="money2">${fmtMoney2(aov)}</div>
        <div class="kpi-sub">เฉลี่ย ${(totalQty / orders.length).toFixed(1)} ชิ้น / บิล</div>
        ${svgSparkline(mAov, '#d97706', 'aov')}
      </div>
      <div class="kpi-card kpi-4">
        <div class="kpi-top"><span class="kpi-label">สัดส่วนบิลสมาชิก</span><div class="kpi-icon"><i data-lucide="user-check"></i></div></div>
        <div class="kpi-val" data-target="${memPct.toFixed(2)}" data-fmt="pct">${fmtPct(memPct)}</div>
        <div class="kpi-sub">สมาชิก ${fmtNum(memOrders)} บิล · Walk-in ${fmtNum(orders.length - memOrders)} บิล</div>
        ${svgSparkline(mMemPct, '#7c3aed', 'mem')}
      </div>
    `;
    animateKpiValues();

    // Spotlight Strip
    const bList = RAW.branches.map((b, i) => {
      const sub = orders.filter((o) => o.branchIdx === i);
      const s = sub.reduce((a, o) => a + o.sales, 0);
      const p = sub.reduce((a, o) => a + o.profit, 0);
      return { ...b, idx: i, sales: s, profit: p, margin: s > 0 ? (p / s) * 100 : 0, eff: s / b.area };
    }).filter((x) => x.sales > 0);
    const spotTop = [...bList].sort((a, b) => b.profit - a.profit)[0];
    const spotEff = [...bList].sort((a, b) => b.eff - a.eff)[0];
    const spotLow = [...bList].sort((a, b) => a.margin - b.margin)[0];
    $('spotlight-strip').innerHTML = `
      <div class="spot-card" data-spot-b="${spotTop.idx}">
        <div class="spot-left"><div class="spot-badge best"><i data-lucide="trophy"></i></div><div><small>สาขากำไรสูงสุด (Top Performer)</small><strong>${spotTop.code} · ${spotTop.name}</strong></div></div>
        <div class="spot-right"><strong>${fmtMoney(spotTop.profit)}</strong><span>Margin ${fmtPct(spotTop.margin)}</span></div>
      </div>
      <div class="spot-card" data-spot-b="${spotEff.idx}">
        <div class="spot-left"><div class="spot-badge eff"><i data-lucide="zap"></i></div><div><small>พื้นที่คุ้มค่าสุด (Best Sales/ตร.ม.)</small><strong>${spotEff.code} · ${spotEff.name}</strong></div></div>
        <div class="spot-right"><strong>${fmtMoney(spotEff.eff)}/ตร.ม.</strong><span>พื้นที่ ${spotEff.area} ตร.ม.</span></div>
      </div>
      <div class="spot-card" data-spot-b="${spotLow.idx}">
        <div class="spot-left"><div class="spot-badge warn"><i data-lucide="alert-circle"></i></div><div><small>สาขาเฝ้าระวัง (Lowest Margin)</small><strong>${spotLow.code} · ${spotLow.name}</strong></div></div>
        <div class="spot-right"><strong>${fmtPct(spotLow.margin)}</strong><span>ยอดขาย ${fmtMoney(spotLow.sales)}</span></div>
      </div>
    `;
    $('spotlight-strip').querySelectorAll('[data-spot-b]').forEach((el) => {
      el.addEventListener('click', () => openBranchDrawer(Number(el.dataset.spotB)));
    });

    // Monthly Sales & Profit (Gradient Bars + Smooth Line)
    const th = chartColors();
    const cMonth = getChart('chart-overview-monthly');
    cMonth.setOption({
      tooltip: { trigger: 'axis', backgroundColor: th.tooltipBg, borderColor: th.tooltipBorder, textStyle: { color: th.title } },
      legend: { data: ['ยอดขายสุทธิ (฿)', 'กำไรขั้นต้น (฿)'], textStyle: { color: th.text } },
      grid: { left: 60, right: 20, top: 40, bottom: 30 },
      xAxis: { type: 'category', data: MONTHS_TH, axisLabel: { color: th.text } },
      yAxis: { type: 'value', axisLabel: { color: th.text, formatter: (v) => (v / 1000) + 'k' }, splitLine: { lineStyle: { color: th.grid } } },
      series: [
        {
          name: 'ยอดขายสุทธิ (฿)', type: 'bar', data: mSales.map((v) => Math.round(v)),
          animationDuration: 800, animationEasing: 'cubicOut', animationDelay: (idx) => idx * 45,
          itemStyle: {
            borderRadius: [7, 7, 0, 0],
            ...th.glow('#818cf8', 16),
            color: new window.echarts.graphic.LinearGradient(0, 0, 0, 1, [
              { offset: 0, color: th.dark ? '#818cf8' : '#4f46e5' },
              { offset: 1, color: th.dark ? '#4f46e5' : '#818cf8' }
            ])
          }
        },
        {
          name: 'กำไรขั้นต้น (฿)', type: 'line', smooth: true, animationDuration: 950,
          data: mProfit.map((v) => Math.round(v)),
          itemStyle: { color: th.dark ? '#34d399' : '#059669' },
          lineStyle: { width: 3, ...th.glow('#34d399', 16) },
          areaStyle: { color: th.dark ? 'rgba(52,211,153,0.2)' : 'rgba(5,150,105,0.12)' }
        }
      ]
    });

    const activeMonths = mSales.map((s, i) => ({ s, i })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s);
    const maxM = activeMonths[0];
    const minM = activeMonths[activeMonths.length - 1];
    $('wsn-overview-monthly').innerHTML = activeMonths.length === 1
      ? `<strong>What:</strong> เดือน <strong>${MONTHS_TH[maxM.i]}</strong> มียอดขายสุทธิ ${fmtMoney(maxM.s)} · <strong>So What:</strong> แสดงผลเฉพาะช่วงเดือนที่เลือก · <strong>Now What:</strong> ขยายช่วงเดือนเพื่อเปรียบเทียบแนวโน้มทั้งปี`
      : `<strong>What:</strong> ยอดขายสูงสุดในเดือน <strong>${MONTHS_TH[maxM.i]}</strong> (${fmtMoney(maxM.s)}) และต่ำสุดในเดือน <strong>${MONTHS_TH[minM.i]}</strong> (${fmtMoney(minM.s)}) · <strong>So What:</strong> มีช่วงพีกชัดเจนตามฤดูกาลและเทศกาล · <strong>Now What:</strong> เตรียมสต็อกและงบโปรโมชันล่วงหน้าก่อนเดือนพีก 1 เดือน`;

    // Channel Mix (Center-Total Donut)
    const chSales = Array(RAW.channels.length).fill(0);
    orders.forEach((o) => chSales[o.chanIdx] += o.sales);
    const chData = RAW.channels.map((name, i) => ({ name, value: Math.round(chSales[i]) })).filter((d) => d.value > 0);
    const cChan = getChart('chart-overview-channel');
    cChan.setOption({
      tooltip: { trigger: 'item', formatter: '{b}: ฿{c} ({d}%)', backgroundColor: th.tooltipBg, textStyle: { color: th.title } },
      title: { text: fmtMoney(totalSales), subtext: 'ยอดขายรวม', left: 'center', top: '37%', textStyle: { fontSize: 15, fontWeight: 700, color: th.title }, subtextStyle: { fontSize: 11, color: th.text } },
      legend: { bottom: 0, textStyle: { color: th.text } },
      color: th.palette,
      series: [{ type: 'pie', radius: ['52%', '76%'], center: ['50%', '44%'], itemStyle: { borderRadius: 7, borderColor: th.tooltipBg, borderWidth: 3, ...th.glow('#38bdf8', 14) }, label: { show: false }, data: chData }]
    });
    const topCh = [...chData].sort((a, b) => b.value - a.value)[0];
    $('wsn-overview-channel').innerHTML = `<strong>What:</strong> ช่องทางหลักคือ <strong>${topCh.name}</strong> (${fmtMoney(topCh.value)}) · <strong>So What:</strong> ลูกค้ายังพึ่งพาหน้าร้านเป็นหลักแต่ช่องทางดิจิทัลมีโอกาสโต · <strong>Now What:</strong> ผลักดันแคมเปญข้ามช่องทาง (O2O) ผ่าน LINE OA`;

    // Branch Chart (Gradient + Data Labels)
    const bSales = Array(RAW.branches.length).fill(0), bProfit = Array(RAW.branches.length).fill(0);
    orders.forEach((o) => { bSales[o.branchIdx] += o.sales; bProfit[o.branchIdx] += o.profit; });
    const cBranch = getChart('chart-overview-branch');
    cBranch.setOption({
      tooltip: { trigger: 'axis', backgroundColor: th.tooltipBg, textStyle: { color: th.title } },
      legend: { data: ['ยอดขายสุทธิ', 'กำไรขั้นต้น'], textStyle: { color: th.text } },
      grid: { left: 65, right: 20, top: 44, bottom: 30 },
      xAxis: { type: 'category', data: RAW.branches.map((b) => b.name), axisLabel: { color: th.text } },
      yAxis: { type: 'value', axisLabel: { color: th.text, formatter: (v) => (v / 1000) + 'k' }, splitLine: { lineStyle: { color: th.grid } } },
      series: [
        {
          name: 'ยอดขายสุทธิ', type: 'bar', data: bSales.map((v) => Math.round(v)),
          label: { show: true, position: 'top', color: th.text, fontSize: 10, formatter: (p) => p.value ? `${Math.round(p.value / 1000)}k` : '' },
          itemStyle: { borderRadius: [6, 6, 0, 0], ...th.glow('#818cf8', 14), color: new window.echarts.graphic.LinearGradient(0, 0, 0, 1, [{ offset: 0, color: th.dark ? '#818cf8' : '#4f46e5' }, { offset: 1, color: th.dark ? '#4f46e5' : '#818cf8' }]) }
        },
        {
          name: 'กำไรขั้นต้น', type: 'bar', data: bProfit.map((v) => Math.round(v)),
          itemStyle: { borderRadius: [6, 6, 0, 0], ...th.glow('#34d399', 14), color: new window.echarts.graphic.LinearGradient(0, 0, 0, 1, [{ offset: 0, color: th.dark ? '#34d399' : '#059669' }, { offset: 1, color: th.dark ? '#059669' : '#34d399' }]) }
        }
      ]
    });
    cBranch.off('click');
    cBranch.on('click', (p) => openBranchDrawer(p.dataIndex));

    const activeBranches = bSales.map((s, i) => ({ s, i })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s);
    const bestB = activeBranches[0].i;
    const lowB = activeBranches[activeBranches.length - 1].i;
    $('wsn-overview-branch').innerHTML = activeBranches.length === 1
      ? `<strong>What:</strong> กำลังแสดงข้อมูลเฉพาะสาขา <strong>${RAW.branches[bestB].name}</strong> (${fmtMoney(bSales[bestB])}) · <strong>So What:</strong> คลิกแท่งกราฟเพื่อดูรายละเอียดเจาะลึกของสาขานี้ · <strong>Now What:</strong> รีเซ็ตตัวกรองสาขาหากต้องการเทียบกับอีก 4 สาขา`
      : `<strong>What:</strong> <strong>${RAW.branches[bestB].name}</strong> ทำยอดสูงสุด (${fmtMoney(bSales[bestB])}) ส่วน <strong>${RAW.branches[lowB].name}</strong> ต่ำสุด (${fmtMoney(bSales[lowB])}) · <strong>So What:</strong> ขนาดพื้นที่และทำเลส่งผลต่อยอดขายรวม · <strong>Now What:</strong> คลิกแท่งกราฟเพื่อดูประสิทธิภาพต่อ ตร.ม. ของแต่ละสาขา`;

    // Executive Insights (5 Qs summary)
    $('executive-insights').innerHTML = `
      <div class="insight-item" data-jump="branches">
        <h4>Q1 · สาขาเด่น vs สาขาที่ต้องปรับปรุง</h4>
        <p>สาขา <strong>${RAW.branches[bestB].name}</strong> สร้างยอดขายและกำไรรวมสูงสุด ขณะที่ <strong>${RAW.branches[lowB].name}</strong> มียอดต่ำสุด — คลิกเพื่อดูยอดขาย/ตร.ม. และเจาะลึกสาขา</p>
      </div>
      <div class="insight-item" data-jump="seasonality">
        <h4>Q2 · ฤดูกาลและช่วงพีก</h4>
        <p>ยอดขายพีกในเดือน <strong>${MONTHS_TH[maxM.i]}</strong> ควรวางแผนสต็อกหมวดสินค้าขายดีและจัดกะพนักงานตาม Heatmap ช่วงเวลา</p>
      </div>
      <div class="insight-item" data-jump="seasonality">
        <h4>Q3 · ความคุ้มค่าของส่วนลด</h4>
        <p>ส่วนลดสูงช่วยเพิ่ม AOV แต่กดดัน Gross Margin % ต้องคุมเพดานส่วนลดไม่ให้กระทบกำไรสุทธิ</p>
      </div>
      <div class="insight-item" data-jump="customers">
        <h4>Q5 · กลุ่มลูกค้าที่ควรลงทุนเพิ่ม</h4>
        <p>กลุ่ม <strong>Champions & Loyal High-Value</strong> สร้างยอดซื้อต่อคนสูงกว่าค่าเฉลี่ยมาก ควรทำแคมเปญรักษาฐานสมาชิกและกระตุ้นกลุ่ม At Risk</p>
      </div>
    `;
    document.querySelectorAll('[data-jump]').forEach((el) => {
      el.addEventListener('click', () => switchTab(el.getAttribute('data-jump')));
    });
  }

  /* ==================== TAB 2: BRANCHES & CHANNELS ==================== */
  function renderBranchesTab(orders) {
    const th = chartColors();
    const bAgg = RAW.branches.map((b, idx) => ({ ...b, idx, orders: 0, sales: 0, profit: 0 }));
    orders.forEach((o) => {
      const b = bAgg[o.branchIdx];
      b.orders++;
      b.sales += o.sales;
      b.profit += o.profit;
    });

    const cEff = getChart('chart-branch-efficiency');
    cEff.setOption({
      tooltip: { trigger: 'axis', backgroundColor: th.tooltipBg, textStyle: { color: th.title } },
      legend: { data: ['ยอดขาย/ตร.ม. (฿)', 'กำไร/ตร.ม. (฿)'], textStyle: { color: th.text } },
      grid: { left: 60, right: 20, top: 38, bottom: 30 },
      xAxis: { type: 'category', data: bAgg.map((b) => b.name), axisLabel: { color: th.text } },
      yAxis: { type: 'value', axisLabel: { color: th.text }, splitLine: { lineStyle: { color: th.grid } } },
      series: [
        { name: 'ยอดขาย/ตร.ม. (฿)', type: 'bar', data: bAgg.map((b) => Math.round(b.sales / b.area)), itemStyle: { borderRadius: [6, 6, 0, 0], ...th.glow('#38bdf8', 14), color: new window.echarts.graphic.LinearGradient(0, 0, 0, 1, [{ offset: 0, color: th.dark ? '#38bdf8' : '#0ea5e9' }, { offset: 1, color: th.dark ? '#0284c7' : '#7dd3fc' }]) } },
        { name: 'กำไร/ตร.ม. (฿)', type: 'bar', data: bAgg.map((b) => Math.round(b.profit / b.area)), itemStyle: { borderRadius: [6, 6, 0, 0], ...th.glow('#34d399', 14), color: new window.echarts.graphic.LinearGradient(0, 0, 0, 1, [{ offset: 0, color: th.dark ? '#34d399' : '#059669' }, { offset: 1, color: th.dark ? '#059669' : '#6ee7b7' }]) } }
      ]
    });
    const bestEff = [...bAgg].sort((a, b) => (b.sales / b.area) - (a.sales / a.area))[0];
    $('wsn-branch-eff').innerHTML = `<strong>What:</strong> สาขา <strong>${bestEff.name}</strong> ทำยอดขายต่อพื้นที่สูงสุด (${fmtMoney(bestEff.sales / bestEff.area)}/ตร.ม.) · <strong>So What:</strong> สาขาขนาดเล็กที่บริหารพื้นที่ดีให้ผลตอบแทนต่อ ตร.ม. สูงมาก · <strong>Now What:</strong> นำการจัดเรียงสินค้าของสาขาเด่นไปปรับใช้กับสาขาพื้นที่ใหญ่`;

    // Channel Trend over 12 months
    const chMonthly = RAW.channels.map(() => Array(12).fill(0));
    orders.forEach((o) => chMonthly[o.chanIdx][o.month - 1] += o.sales);
    const cTrend = getChart('chart-channel-trend');
    cTrend.setOption({
      tooltip: { trigger: 'axis', backgroundColor: th.tooltipBg, textStyle: { color: th.title } },
      legend: { data: RAW.channels, textStyle: { color: th.text } },
      color: th.palette,
      grid: { left: 55, right: 20, top: 38, bottom: 30 },
      xAxis: { type: 'category', data: MONTHS_TH, axisLabel: { color: th.text } },
      yAxis: { type: 'value', axisLabel: { color: th.text, formatter: (v) => (v / 1000) + 'k' }, splitLine: { lineStyle: { color: th.grid } } },
      series: RAW.channels.map((ch, ci) => ({
        name: ch, type: 'line', smooth: true,
        lineStyle: { width: 3, ...th.glow(th.palette[ci % th.palette.length], 12) },
        areaStyle: { opacity: th.dark ? 0.12 : 0.08 },
        data: chMonthly[ci].map((v) => Math.round(v))
      }))
    });
    $('wsn-channel-trend').innerHTML = `<strong>What:</strong> <strong>หน้าร้าน</strong> ทำยอดขายสูงสุดทุกเดือน (฿97k–฿140k) ขณะที่ <strong>LINE</strong> เติบโตพุ่งจาก ฿5.1k (ม.ค.) สู่ ฿55.8k (ธ.ค.) และ <strong>ไม่ระบุ</strong> ต่ำสุด · <strong>So What:</strong> ช่องทาง LINE OA เติบโตกว่า 10 เท่าตลอดปี · <strong>Now What:</strong> จัดงบโปรโมชันและระบบสั่งซื้อผ่าน LINE OA ในปี 2568`;

    // Branch Table with Rank Badges, Progress Bars & Sort
    const enrichedB = bAgg.map((b) => ({ ...b, margin: b.sales > 0 ? (b.profit / b.sales) * 100 : 0, eff: b.sales / b.area }));
    const sorted = [...enrichedB].sort((a, b) => {
      const av = a[SORT_B.col], bv = b[SORT_B.col];
      return typeof av === 'string' ? av.localeCompare(bv) * SORT_B.dir : (av - bv) * SORT_B.dir;
    });
    const maxBSales = Math.max(...sorted.map((b) => b.sales), 1);
    $('table-branches').querySelector('tbody').innerHTML = sorted.map((b, i) => {
      const m = b.margin;
      const pctW = Math.round((b.sales / maxBSales) * 100);
      return `
        <tr class="clickable" data-branch-idx="${b.idx}">
          <td><span class="rank-badge ${i < 3 ? 'rank-' + (i + 1) : ''}">#${i + 1}</span> <code>${b.code}</code></td>
          <td><strong>${b.name}</strong></td>
          <td>${b.province}</td>
          <td class="num">${fmtNum(b.area)}</td>
          <td class="num">${fmtNum(b.orders)}</td>
          <td class="num">
            <div class="prog-cell">
              <span>${fmtMoney2(b.sales)}</span>
              <div class="prog-track"><div class="prog-fill" style="width:${pctW}%"></div></div>
            </div>
          </td>
          <td class="num">${fmtMoney2(b.profit)}</td>
          <td class="num"><span class="pill ${m >= 25 ? 'pill-good' : 'pill-warn'}">${fmtPct(m)}</span></td>
          <td class="num">${fmtMoney(b.eff)}</td>
          <td><button class="btn btn-outline btn-sm">เจาะลึก</button></td>
        </tr>
      `;
    }).join('');

    $('table-branches').querySelectorAll('tr[data-branch-idx]').forEach((tr) => {
      tr.addEventListener('click', () => openBranchDrawer(Number(tr.getAttribute('data-branch-idx'))));
    });
  }

  /* ==================== TAB 3: SEASONALITY & DISCOUNTS ==================== */
  function renderSeasonalityTab(orders, items) {
    const th = chartColors();
    const orderMonth = new Int8Array(RAW.orders.length);
    RAW.orders.forEach((o, i) => orderMonth[i] = o[1]);

    const catMonth = RAW.categories.map(() => Array(12).fill(0));
    const prodAgg = RAW.products.map((p) => ({ ...p, qty: 0, sales: 0, profit: 0 }));

    items.forEach((it) => {
      const m = orderMonth[it[0]] - 1;
      const p = prodAgg[it[1]];
      catMonth[p.catIdx][m] += it[3];
      p.qty += it[2];
      p.sales += it[3];
      p.profit += it[4];
    });

    const cCat = getChart('chart-category-season');
    cCat.setOption({
      tooltip: { trigger: 'axis', backgroundColor: th.tooltipBg, textStyle: { color: th.title } },
      legend: { top: 0, data: RAW.categories, textStyle: { color: th.text, fontSize: 11 } },
      color: th.palette,
      grid: { left: 55, right: 20, top: 64, bottom: 30 },
      xAxis: { type: 'category', data: MONTHS_TH, axisLabel: { color: th.text } },
      yAxis: { type: 'value', axisLabel: { color: th.text, formatter: (v) => (v / 1000) + 'k' }, splitLine: { lineStyle: { color: th.grid } } },
      series: RAW.categories.map((cat, ci) => ({
        name: cat, type: 'line', smooth: true,
        lineStyle: { width: 2.5, ...th.glow(th.palette[ci % th.palette.length], 12) },
        data: catMonth[ci].map((v) => Math.round(v))
      }))
    });
    $('wsn-category-season').innerHTML = `<strong>What:</strong> หมวดสินค้าอุปโภคบริโภคและเครื่องดื่มขยับตัวสูงขึ้นในช่วงเทศกาล · <strong>So What:</strong> ความต้องการสินค้ามีความผันผวนตามฤดูกาล · <strong>Now What:</strong> จัดชุดสินค้า (Bundle) ตามฤดูกาลเพื่อดันยอดขายหมวดรอง`;

    // Peak Hours Chart: Weekday (Mon-Fri) vs Weekend (Sat-Sun)
    const hours = Array.from({ length: 16 }, (_, i) => i + 7); // 07:00 - 22:00
    const wkday = Array(hours.length).fill(0);
    const wkend = Array(hours.length).fill(0);
    orders.forEach((o) => {
      const hIdx = o.hour - 7;
      if (hIdx < 0 || hIdx >= hours.length) return;
      if (o.dow >= 5) wkend[hIdx]++;
      else wkday[hIdx]++;
    });
    const wkdayAvg = wkday.map((c) => Number((c / 5).toFixed(1)));
    const wkendAvg = wkend.map((c) => Number((c / 2).toFixed(1)));
    const totalByHour = hours.map((_, i) => wkday[i] + wkend[i]);
    const peakIdx = totalByHour.indexOf(Math.max(...totalByHour));

    const cHeat = getChart('chart-time-heatmap');
    cHeat.setOption({
      tooltip: { trigger: 'axis', backgroundColor: th.tooltipBg, borderColor: th.tooltipBorder, textStyle: { color: th.title } },
      legend: { top: 0, data: ['วันธรรมดา (จ.–ศ.) เฉลี่ย/วัน', 'วันหยุด (ส.–อา.) เฉลี่ย/วัน'], textStyle: { color: th.text, fontSize: 11 } },
      grid: { left: 45, right: 20, top: 42, bottom: 30 },
      xAxis: { type: 'category', data: hours.map((h) => `${h}:00`), axisLabel: { color: th.text, fontSize: 10 } },
      yAxis: { type: 'value', name: 'บิล/วัน', axisLabel: { color: th.text }, splitLine: { lineStyle: { color: th.grid } } },
      series: [
        { name: 'วันธรรมดา (จ.–ศ.) เฉลี่ย/วัน', type: 'line', smooth: true, data: wkdayAvg, itemStyle: { color: th.dark ? '#818cf8' : '#4f46e5' }, lineStyle: { width: 3, ...th.glow('#818cf8', 14) }, areaStyle: { color: th.dark ? 'rgba(129,140,248,0.18)' : 'rgba(79,70,229,0.10)' } },
        { name: 'วันหยุด (ส.–อา.) เฉลี่ย/วัน', type: 'line', smooth: true, data: wkendAvg, itemStyle: { color: th.dark ? '#34d399' : '#059669' }, lineStyle: { width: 3, ...th.glow('#34d399', 14) }, areaStyle: { color: th.dark ? 'rgba(52,211,153,0.18)' : 'rgba(5,150,105,0.10)' } }
      ]
    }, true);
    $('wsn-time-heatmap').innerHTML = `<strong>What:</strong> ช่วงเวลาขายดีที่สุดคือ <strong>${hours[peakIdx]}:00 น.</strong> (${fmtNum(totalByHour[peakIdx])} บิลรวมทั้งปี) และวันหยุด (ส.–อา.) มียอดบิลเฉลี่ยต่อวันสูงกว่าวันธรรมดา · <strong>So What:</strong> ความหนาแน่นลูกค้าต่างกันตามช่วงเวลา · <strong>Now What:</strong> เพิ่มพนักงานแคชเชียร์ช่วง <strong>${hours[peakIdx]}:00 น.</strong> และจัด Flash Deal ช่วงบ่ายวันธรรมดา`;

    // Discount Impact (Q3)
    const discBuckets = [
      { label: '0% (ไม่ลด)', min: 0, max: 0, orders: 0, sales: 0, profit: 0 },
      { label: '1–5%', min: 0.01, max: 5, orders: 0, sales: 0, profit: 0 },
      { label: '6–10%', min: 5.01, max: 10, orders: 0, sales: 0, profit: 0 },
      { label: '11–15%', min: 10.01, max: 15, orders: 0, sales: 0, profit: 0 },
      { label: '16–20%', min: 15.01, max: 100, orders: 0, sales: 0, profit: 0 },
    ];
    orders.forEach((o) => {
      const b = discBuckets.find((bk) => o.disc >= bk.min && o.disc <= bk.max);
      if (b) { b.orders++; b.sales += o.sales; b.profit += o.profit; }
    });
    const cDisc = getChart('chart-discount-impact');
    cDisc.setOption({
      tooltip: { trigger: 'axis', backgroundColor: th.tooltipBg, textStyle: { color: th.title } },
      legend: { data: ['AOV (฿/บิล)', 'Gross Margin (%)'], textStyle: { color: th.text } },
      grid: { left: 55, right: 50, top: 38, bottom: 30 },
      xAxis: { type: 'category', data: discBuckets.map((b) => b.label), axisLabel: { color: th.text } },
      yAxis: [
        { type: 'value', name: 'AOV (฿)', axisLabel: { color: th.text }, splitLine: { lineStyle: { color: th.grid } } },
        { type: 'value', name: 'Margin %', axisLabel: { color: th.text, formatter: '{value}%' }, splitLine: { show: false } }
      ],
      series: [
        { name: 'AOV (฿/บิล)', type: 'bar', data: discBuckets.map((b) => b.orders ? Math.round(b.sales / b.orders) : 0), itemStyle: { color: th.dark ? '#818cf8' : '#4f46e5', borderRadius: [5, 5, 0, 0], ...th.glow('#818cf8', 14) } },
        { name: 'Gross Margin (%)', type: 'line', yAxisIndex: 1, smooth: true, data: discBuckets.map((b) => b.sales ? Number(((b.profit / b.sales) * 100).toFixed(1)) : 0), itemStyle: { color: th.dark ? '#fb7185' : '#e11d48' }, lineStyle: { width: 3, ...th.glow('#fb7185', 14) } }
      ]
    });
    const m0 = discBuckets[0].sales ? ((discBuckets[0].profit / discBuckets[0].sales) * 100).toFixed(1) : '0.0';
    const m20 = discBuckets[4].sales ? ((discBuckets[4].profit / discBuckets[4].sales) * 100).toFixed(1) : '0.0';
    $('wsn-discount-impact').innerHTML = `<strong>What:</strong> ยิ่งให้ส่วนลดสูง Gross Margin % ยิ่งลดลงต่อเนื่องจาก <strong>${m0}%</strong> (0%) เหลือเพียง <strong>${m20}%</strong> (16–20%) และ AOV ไม่ได้เพิ่มขึ้น · <strong>So What:</strong> การลดราคาไม่ช่วยเพิ่มยอดต่อบิล แต่กัดกร่อนกำไร (r = -0.64) · <strong>Now What:</strong> ลดการใช้ส่วนลดพร่ำเพรื่อ โดยเฉพาะสาขา B03 (ส่วนลดเฉลี่ย 12.34%)`;

    // Top 10 Products Table with Rank, Progress Bar & Sort
    const enrichedP = prodAgg.map((p) => ({ ...p, margin: p.sales > 0 ? (p.profit / p.sales) * 100 : 0 }));
    const top10Base = [...enrichedP].sort((a, b) => b.sales - a.sales).slice(0, 10);
    const topProds = [...top10Base].sort((a, b) => {
      const av = a[SORT_P.col], bv = b[SORT_P.col];
      return typeof av === 'string' ? av.localeCompare(bv) * SORT_P.dir : (av - bv) * SORT_P.dir;
    });
    const maxPSales = Math.max(...topProds.map((p) => p.sales), 1);
    $('table-top-products').querySelector('tbody').innerHTML = topProds.map((p, i) => {
      const m = p.margin;
      const pctW = Math.round((p.sales / maxPSales) * 100);
      return `
        <tr>
          <td><span class="rank-badge ${i < 3 ? 'rank-' + (i + 1) : ''}">#${i + 1}</span> <code>${p.id}</code></td>
          <td><strong>${p.name}</strong></td>
          <td>${p.category}</td>
          <td class="num">${fmtNum(p.qty)}</td>
          <td class="num">
            <div class="prog-cell">
              <span>${fmtMoney2(p.sales)}</span>
              <div class="prog-track"><div class="prog-fill" style="width:${pctW}%"></div></div>
            </div>
          </td>
          <td class="num">${fmtMoney2(p.profit)}</td>
          <td class="num"><span class="pill ${m >= 25 ? 'pill-good' : 'pill-warn'}">${fmtPct(m)}</span></td>
        </tr>
      `;
    }).join('');
  }

  /* ==================== TAB 4: CUSTOMERS & RFM ==================== */
  function renderCustomersTab(orders) {
    const th = chartColors();
    const rfm = RAW.rfm_segments;

    const cRfm = getChart('chart-rfm-segments');
    cRfm.setOption({
      tooltip: { trigger: 'axis', backgroundColor: th.tooltipBg, textStyle: { color: th.title } },
      grid: { left: 175, right: 52, top: 20, bottom: 30 },
      xAxis: { type: 'value', axisLabel: { color: th.text, formatter: (v) => (v / 1000) + 'k' }, splitLine: { lineStyle: { color: th.grid } } },
      yAxis: { type: 'category', data: rfm.map((r) => r.segment.split(' (')[0]), axisLabel: { color: th.text } },
      series: [{
        type: 'bar', data: rfm.map((r) => Math.round(r.sales)),
        label: { show: true, position: 'right', color: th.text, fontSize: 10, formatter: (p) => `${Math.round(p.value / 1000)}k` },
        itemStyle: { borderRadius: [0, 7, 7, 0], ...th.glow('#818cf8', 14), color: new window.echarts.graphic.LinearGradient(0, 0, 1, 0, [{ offset: 0, color: th.dark ? '#4f46e5' : '#6366f1' }, { offset: 1, color: th.dark ? '#818cf8' : '#4f46e5' }]) }
      }]
    });
    const topSeg = rfm[0];
    $('wsn-rfm').innerHTML = `<strong>What:</strong> กลุ่ม <strong>${topSeg.segment}</strong> (${fmtNum(topSeg.customers)} คน) สร้างยอดซื้อรวมสูงสุด ${fmtMoney(topSeg.sales)} · <strong>So What:</strong> ลูกค้ากลุ่มนี้คือหัวใจของรายได้ประจำ · <strong>Now What:</strong> ลงทุนงบ CRM รักษากลุ่ม Champions และส่งคูปองดึงกลับกลุ่ม At Risk`;

    // Member Tiers from filtered orders (Center-Total Donut)
    const tierSales = Array(RAW.tiers.length).fill(0);
    orders.forEach((o) => tierSales[o.tierIdx] += o.sales);
    const tierTotal = tierSales.reduce((a, b) => a + b, 0);
    const cTier = getChart('chart-member-tiers');
    cTier.setOption({
      tooltip: { trigger: 'item', formatter: '{b}: ฿{c} ({d}%)', backgroundColor: th.tooltipBg, textStyle: { color: th.title } },
      title: { text: fmtMoney(tierTotal), subtext: 'ยอดรวม', left: 'center', top: '37%', textStyle: { fontSize: 14, fontWeight: 700, color: th.title }, subtextStyle: { fontSize: 11, color: th.text } },
      legend: { bottom: 0, textStyle: { color: th.text } },
      color: th.dark ? ['#94a3b8', '#fbbf24', '#38bdf8', '#fde047'] : ['#94a3b8', '#d97706', '#64748b', '#eab308'],
      series: [{ type: 'pie', radius: ['48%', '74%'], center: ['50%', '44%'], itemStyle: { borderRadius: 6, borderColor: th.tooltipBg, borderWidth: 3, ...th.glow('#fbbf24', 12) }, label: { show: false }, data: RAW.tiers.map((t, i) => ({ name: t, value: Math.round(tierSales[i]) })) }]
    });
    $('wsn-member-tiers').innerHTML = `<strong>What:</strong> ยอดขายมาจากทั้งกลุ่ม Non-Member และสมาชิก Bronze/Silver/Gold · <strong>So What:</strong> ยังมีลูกค้า Walk-in จำนวนมากที่ยังไม่ได้สมัครสมาชิก · <strong>Now What:</strong> จัดแคมเปญชวนสมัครสมาชิกหน้าเคาน์เตอร์เพื่อเก็บข้อมูลพฤติกรรมต่อ`;

    // Age x Gender
    const ag = RAW.demographics.age_gender;
    const ageKeys = Object.keys(ag);
    const cAge = getChart('chart-age-gender');
    cAge.setOption({
      tooltip: { trigger: 'axis', backgroundColor: th.tooltipBg, textStyle: { color: th.title } },
      legend: { data: ['หญิง (F)', 'ชาย (M)', 'ไม่ระบุ'], textStyle: { color: th.text } },
      grid: { left: 45, right: 20, top: 38, bottom: 30 },
      xAxis: { type: 'category', data: ageKeys, axisLabel: { color: th.text } },
      yAxis: { type: 'value', axisLabel: { color: th.text }, splitLine: { lineStyle: { color: th.grid } } },
      series: [
        { name: 'หญิง (F)', type: 'bar', stack: 'ag', data: ageKeys.map((k) => ag[k].F || 0), itemStyle: { color: th.dark ? '#f472b6' : '#ec4899', ...th.glow('#f472b6', 10) } },
        { name: 'ชาย (M)', type: 'bar', stack: 'ag', data: ageKeys.map((k) => ag[k].M || 0), itemStyle: { color: th.dark ? '#38bdf8' : '#0ea5e9', ...th.glow('#38bdf8', 10) } },
        { name: 'ไม่ระบุ', type: 'bar', stack: 'ag', data: ageKeys.map((k) => ag[k]['ไม่ระบุ'] || 0), itemStyle: { color: '#94a3b8' } }
      ]
    });

    $('table-rfm').querySelector('tbody').innerHTML = rfm.map((r) => `
      <tr>
        <td><strong>${r.segment}</strong></td>
        <td class="num">${fmtNum(r.customers)}</td>
        <td class="num">${fmtMoney(r.sales)}</td>
        <td class="num">${fmtMoney2(r.avg_monetary)}</td>
        <td class="num">${r.avg_recency}</td>
      </tr>
    `).join('');
  }

  /* ==================== TAB 5: EDA ==================== */
  function renderEDATab() {
    const th = chartColors();
    const eda = RAW.eda;

    const cHist = getChart('chart-eda-hist');
    cHist.setOption({
      tooltip: { trigger: 'axis', backgroundColor: th.tooltipBg, textStyle: { color: th.title } },
      grid: { left: 50, right: 20, top: 20, bottom: 55 },
      xAxis: { type: 'category', data: eda.histograms.order_net_sales.labels, axisLabel: { color: th.text, rotate: 30, fontSize: 10 } },
      yAxis: { type: 'value', axisLabel: { color: th.text }, splitLine: { lineStyle: { color: th.grid } } },
      series: [{ type: 'bar', data: eda.histograms.order_net_sales.counts, itemStyle: { borderRadius: [5, 5, 0, 0], ...th.glow('#818cf8', 14), color: new window.echarts.graphic.LinearGradient(0, 0, 0, 1, [{ offset: 0, color: th.dark ? '#818cf8' : '#4f46e5' }, { offset: 1, color: th.dark ? '#4f46e5' : '#818cf8' }]) } }]
    });

    const bNames = Object.keys(eda.boxplots.order_net_sales_by_branch);
    const bVals = Object.values(eda.boxplots.order_net_sales_by_branch);
    const cBox = getChart('chart-eda-boxplot');
    cBox.setOption({
      tooltip: { trigger: 'item', backgroundColor: th.tooltipBg, textStyle: { color: th.title } },
      grid: { left: 55, right: 20, top: 25, bottom: 30 },
      xAxis: { type: 'category', data: bNames, axisLabel: { color: th.text } },
      yAxis: { type: 'value', axisLabel: { color: th.text }, splitLine: { lineStyle: { color: th.grid } } },
      series: [{ name: 'ยอดต่อบิล', type: 'boxplot', data: bVals, itemStyle: { color: th.dark ? 'rgba(56,189,248,0.22)' : 'rgba(79,70,229,0.25)', borderColor: th.dark ? '#38bdf8' : '#4f46e5', ...th.glow('#38bdf8', 12) } }]
    });

    const corr = eda.correlation;
    const cData = [];
    for (let i = 0; i < corr.labels.length; i++) {
      for (let j = 0; j < corr.labels.length; j++) {
        const val = corr.matrix[i][j];
        cData.push({
          value: [j, i, val],
          label: { color: Math.abs(val) >= 0.45 ? '#ffffff' : '#0f172a', fontWeight: Math.abs(val) >= 0.45 ? 'bold' : 'normal' }
        });
      }
    }
    const cCorr = getChart('chart-eda-corr');
    cCorr.setOption({
      tooltip: { position: 'top', formatter: (p) => `${corr.labels[p.data.value[1]]} vs ${corr.labels[p.data.value[0]]}: r = ${p.data.value[2]}` },
      grid: { left: 100, right: 20, top: 20, bottom: 72 },
      xAxis: { type: 'category', data: corr.labels, axisLabel: { color: th.text, rotate: 18, fontSize: 10 } },
      yAxis: { type: 'category', data: corr.labels, axisLabel: { color: th.text, fontSize: 10 } },
      visualMap: { min: -1, max: 1, orient: 'horizontal', left: 'center', bottom: 4, itemWidth: 12, itemHeight: 110, textStyle: { color: th.text, fontSize: 10 }, inRange: { color: ['#e11d48', '#f8fafc', '#059669'] } },
      series: [{ type: 'heatmap', data: cData, label: { show: true, fontSize: 11 } }]
    });

    const statNames = {
      order_net_sales: 'ยอดสุทธิต่อบิล (฿)',
      order_gross_profit: 'กำไรขั้นต้นต่อบิล (฿)',
      order_discount_pct: 'ส่วนลดระดับบิล (%)',
      item_qty: 'จำนวนชิ้นต่อรายการ',
      item_unit_price: 'ราคาต่อหน่วย (฿)'
    };
    $('table-eda-stats').querySelector('tbody').innerHTML = Object.entries(eda.stats).map(([k, s]) => `
      <tr>
        <td><strong>${statNames[k] || k}</strong></td>
        <td class="num">${fmtNum(s.count)}</td>
        <td class="num">${s.mean.toLocaleString('th-TH')}</td>
        <td class="num">${s.median.toLocaleString('th-TH')}</td>
        <td class="num">${s.std.toLocaleString('th-TH')}</td>
        <td class="num">${s.iqr.toLocaleString('th-TH')}</td>
        <td class="num">${s.p95.toLocaleString('th-TH')}</td>
        <td class="num">${s.max.toLocaleString('th-TH')}</td>
      </tr>
    `).join('');
  }

  /* ==================== TAB 6: QUALITY & PERFORMANCE ==================== */
  function renderQualityTab() {
    const m = RAW.meta.cleaning_metrics;
    $('dq-scorecards').innerHTML = `
      <div class="dq-card"><h4>1. Completeness (ความครบถ้วน)</h4><p>คงบิล Walk-in <strong>${fmtNum(m.orders.non_member_orders_kept)}</strong> บิล, เติมราคาว่าง <strong>${fmtNum(m.order_items.unit_price_imputed_from_list)}</strong> รายการ, เติมต้นทุนสินค้า <strong>${m.products.cost_price_imputed}</strong> รายการ</p></div>
      <div class="dq-card"><h4>2. Accuracy (ความถูกต้อง)</h4><p>แปลงปี พ.ศ. <strong>${fmtNum(m.orders.be_year_converted + m.customers.birth_date_be_converted)}</strong> จุด, แก้ราคา ×100 <strong>${m.order_items.unit_price_x100_fixed}</strong> รายการ, แก้ส่วนลดทศนิยม <strong>${m.orders.discount_decimal_to_pct_fixed}</strong> บิล, ล้าง ฿/บาท <strong>${fmtNum(m.order_items.unit_price_symbol_cleaned)}</strong> รายการ</p></div>
      <div class="dq-card"><h4>3. Consistency (ความสอดคล้อง)</h4><p>ลบซ้ำ <strong>${m.orders.exact_duplicates_removed + m.order_items.exact_duplicates_removed}</strong> แถว, รวมเบอร์ซ้ำ <strong>${m.customers.duplicate_phone_merged}</strong> คู่, ปรับช่องทาง <strong>${fmtNum(m.orders.channel_standardized_or_unknown)}</strong> บิล, FK 100%</p></div>
      <div class="dq-card"><h4>4. Timeliness (ความทันเวลา)</h4><p>แยกบิลเกิน Cutoff 31 ธ.ค. 2024 ออก <strong>${m.orders.outside_2024_cutoff_quarantined}</strong> บิล และคงรายการคืนสินค้า <strong>${m.order_items.returns_negative_qty_kept}</strong> แถว</p></div>
    `;

    const tblNames = ['branches', 'products', 'customers', 'orders', 'order_items'];
    $('table-dq-before-after').querySelector('tbody').innerHTML = tblNames.map((t) => {
      const r = m[t];
      const pct = ((r.cleaned_rows / r.raw_rows) * 100).toFixed(2);
      return `
        <tr>
          <td><code>${t}.csv</code></td>
          <td class="num">${fmtNum(r.raw_rows)}</td>
          <td class="num"><strong>${fmtNum(r.cleaned_rows)}</strong></td>
          <td class="num">${fmtNum(r.exact_duplicates_removed || 0)}</td>
          <td class="num">${fmtNum(r.quarantined_rows)}</td>
          <td class="num"><span class="pill pill-good">${pct}%</span></td>
        </tr>
      `;
    }).join('');

    $('perf-telemetry').innerHTML = `
      <div class="perf-stat"><small>Initial Data Load Time</small><strong>${TELEMETRY.loadMs} ms</strong></div>
      <div class="perf-stat"><small>Live Filter Latency</small><strong>${TELEMETRY.filterMs} ms</strong></div>
      <div class="perf-stat"><small>Pre-joined Payload Size</small><strong>811.1 KB</strong></div>
      <div class="perf-stat"><small>Active Interactive Charts</small><strong>${TELEMETRY.chartCount} กราฟ</strong></div>
    `;

    const q = $('f-search').value.trim().toLowerCase();
    const dictRows = RAW.data_dictionary.filter((d) => !q || d.table.includes(q) || d.field.toLowerCase().includes(q) || d.desc.toLowerCase().includes(q));
    $('table-dictionary').querySelector('tbody').innerHTML = dictRows.map((d) => `
      <tr>
        <td><code>${d.table}</code></td>
        <td><strong><code>${d.field}</code></strong></td>
        <td>${d.type}</td>
        <td>${d.desc}</td>
      </tr>
    `).join('');
  }

  /* ==================== DRILL-DOWN DRAWER ==================== */
  function openBranchDrawer(bIdx) {
    const b = RAW.branches[bIdx];
    if (!b) return;
    const { orders } = LAST_FILTERED;
    const bOrders = orders.filter((o) => o.branchIdx === bIdx);
    const sales = bOrders.reduce((s, o) => s + o.sales, 0);
    const profit = bOrders.reduce((s, o) => s + o.profit, 0);
    const margin = sales > 0 ? (profit / sales) * 100 : 0;

    const chCounts = RAW.channels.map((c, ci) => ({
      name: c,
      sales: bOrders.filter((o) => o.chanIdx === ci).reduce((s, o) => s + o.sales, 0)
    })).filter((x) => x.sales > 0);
    const bmSales = Array(12).fill(0);
    bOrders.forEach((o) => bmSales[o.month - 1] += o.sales);

    $('drawer-title').textContent = `สาขา ${b.code} · ${b.name} (${b.province})`;
    $('drawer-body').innerHTML = `
      <div class="kpi-grid" style="grid-template-columns:1fr 1fr">
        <div class="kpi-card kpi-0"><div class="kpi-label">ยอดขายสุทธิ</div><div class="kpi-val">${fmtMoney(sales)}</div></div>
        <div class="kpi-card kpi-1"><div class="kpi-label">กำไรขั้นต้น</div><div class="kpi-val">${fmtMoney(profit)}</div></div>
        <div class="kpi-card kpi-2"><div class="kpi-label">Gross Margin</div><div class="kpi-val">${fmtPct(margin)}</div></div>
        <div class="kpi-card kpi-3"><div class="kpi-label">ยอดขาย / ตร.ม.</div><div class="kpi-val">${fmtMoney(sales / b.area)}</div></div>
      </div>
      <div class="card">
        <h4 style="margin:0 0 8px">แนวโน้มยอดขายรายเดือนของสาขา ${b.name}</h4>
        <div id="drawer-branch-chart" style="width:100%;height:190px"></div>
      </div>
      <div class="card">
        <h4 style="margin:0 0 6px">ข้อมูลสาขา</h4>
        <p style="margin:0;font-size:0.85rem;color:var(--text-muted)">เปิดบริการ: <strong>${b.open_date}</strong> · พื้นที่: <strong>${b.area} ตร.ม.</strong> · จำนวนบิล (ตามตัวกรอง): <strong>${fmtNum(bOrders.length)}</strong></p>
      </div>
      <div class="card">
        <h4 style="margin:0 0 6px">ยอดขายแยกตามช่องทางของสาขานี้</h4>
        <div style="display:grid;gap:8px;margin-top:4px">
          ${chCounts.map((c) => `<div style="display:flex;justify-content:space-between;font-size:0.86rem"><span>${c.name}</span><strong>${fmtMoney2(c.sales)}</strong></div>`).join('')}
        </div>
      </div>
      <button class="btn btn-primary" id="btn-filter-this-branch">กรองทั้งแดชบอร์ดเฉพาะสาขานี้</button>
    `;
    $('btn-filter-this-branch').addEventListener('click', () => {
      $('f-branch').value = String(bIdx);
      closeDrawer();
      renderAll();
    });

    $('drawer-backdrop').classList.remove('hidden');
    $('drilldown-drawer').classList.remove('hidden');
    setTimeout(() => {
      const th = chartColors();
      const dc = getChart('drawer-branch-chart');
      if (dc) {
        dc.setOption({
          tooltip: { trigger: 'axis', backgroundColor: th.tooltipBg, textStyle: { color: th.title } },
          grid: { left: 45, right: 12, top: 15, bottom: 25 },
          xAxis: { type: 'category', data: MONTHS_TH, axisLabel: { color: th.text, fontSize: 10 } },
          yAxis: { type: 'value', axisLabel: { color: th.text, fontSize: 10, formatter: (v) => (v / 1000) + 'k' }, splitLine: { lineStyle: { color: th.grid } } },
          series: [{ type: 'line', smooth: true, data: bmSales.map(Math.round), itemStyle: { color: th.dark ? '#38bdf8' : '#4f46e5' }, lineStyle: { width: 3, ...th.glow('#38bdf8', 14) }, areaStyle: { color: th.dark ? 'rgba(56,189,248,0.22)' : 'rgba(79,70,229,0.16)' } }]
        }, true);
        dc.resize();
      }
    }, 60);
  }

  function closeDrawer() {
    $('drawer-backdrop').classList.add('hidden');
    $('drilldown-drawer').classList.add('hidden');
  }

  /* ==================== NAVIGATION & ACTIONS ==================== */
  function switchTab(tab) {
    CURRENT_TAB = tab;
    document.querySelectorAll('.nav-item').forEach((btn) => btn.classList.toggle('active', btn.dataset.tab === tab));
    document.querySelectorAll('.tab-view').forEach((sec) => sec.classList.toggle('active', sec.id === `tab-${tab}`));
    $('bc-current').textContent = TAB_TITLES[tab] || tab;
    $('sidebar').classList.remove('open');
    renderAll();
  }

  function resetFilters() {
    $('f-month-start').value = '1';
    $('f-month-end').value = '12';
    $('f-branch').value = 'all';
    $('f-channel').value = 'all';
    $('f-category').value = 'all';
    $('f-member').value = 'all';
    $('f-search').value = '';
    renderAll();
    showToast('รีเซ็ตตัวกรองทั้งหมดเรียบร้อย');
  }

  function exportFilteredCSV() {
    const { orders } = LAST_FILTERED;
    if (!orders.length) return;
    const header = ['order_id', 'month', 'branch', 'channel', 'discount_pct', 'is_member', 'net_sales', 'gross_profit', 'qty'];
    const lines = [header.join(',')];
    orders.forEach((o) => {
      lines.push([
        o.id,
        o.month,
        RAW.branches[o.branchIdx].name,
        RAW.channels[o.chanIdx],
        o.disc,
        o.isMember ? 'Member' : 'Non-Member',
        o.sales.toFixed(2),
        o.profit.toFixed(2),
        o.qty
      ].join(','));
    });
    const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `nr_mart_2024_filtered_${orders.length}_orders.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`ส่งออก CSV สำเร็จ (${fmtNum(orders.length)} บิล)`);
  }

  function initEvents() {
    document.querySelectorAll('.nav-item').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });
    document.querySelector('.bc-root').addEventListener('click', () => switchTab('overview'));

    ['f-month-start', 'f-month-end', 'f-branch', 'f-channel', 'f-category', 'f-member'].forEach((id) => {
      $(id).addEventListener('change', renderAll);
    });
    $('f-search').addEventListener('input', renderAll);
    $('btn-reset-filters').addEventListener('click', resetFilters);
    $('btn-empty-reset').addEventListener('click', resetFilters);
    $('btn-error-retry').addEventListener('click', loadDashboardData);
    $('btn-export-csv').addEventListener('click', exportFilteredCSV);
    $('btn-print').addEventListener('click', () => window.print());

    $('btn-theme-toggle').addEventListener('click', () => {
      const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
      const next = isDark ? 'light' : 'dark';
      document.documentElement.setAttribute('data-theme', next);
      localStorage.setItem('nrmart_theme', next);
      $('theme-icon').setAttribute('data-lucide', next === 'dark' ? 'sun' : 'moon');
      refreshIcons();
      renderAll();
      showToast(next === 'dark' ? 'เปิดโหมดมืดเรืองแสงนีออน 🌙' : 'เปิดโหมดสว่าง ☀️');
    });

    $('btn-open-sidebar').addEventListener('click', () => $('sidebar').classList.add('open'));
    $('btn-close-sidebar').addEventListener('click', () => $('sidebar').classList.remove('open'));
    $('btn-close-drawer').addEventListener('click', closeDrawer);
    $('drawer-backdrop').addEventListener('click', closeDrawer);

    $('btn-open-guide').addEventListener('click', () => $('guide-modal').classList.remove('hidden'));
    $('btn-close-guide').addEventListener('click', () => $('guide-modal').classList.add('hidden'));
    document.querySelectorAll('[data-test-state]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const st = btn.dataset.testState;
        $('guide-modal').classList.add('hidden');
        if (st === 'normal') renderAll();
        else setUIState(st);
      });
    });

    window.addEventListener('resize', () => {
      Object.values(CHARTS).forEach((c) => c && c.resize());
    });

    document.querySelectorAll('th[data-sort-b]').forEach((th) => {
      th.addEventListener('click', () => {
        const col = th.dataset.sortB;
        SORT_B = { col, dir: SORT_B.col === col ? -SORT_B.dir : -1 };
        renderAll();
      });
    });
    document.querySelectorAll('th[data-sort-p]').forEach((th) => {
      th.addEventListener('click', () => {
        const col = th.dataset.sortP;
        SORT_P = { col, dir: SORT_P.col === col ? -SORT_P.dir : -1 };
        renderAll();
      });
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === '/' && document.activeElement.tagName !== 'INPUT') {
        e.preventDefault();
        $('f-search').focus();
      }
    });
  }

  function initHeroCanvas() {
    const canvas = $('hero-bg-canvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let w = 0, h = 0, dpr = 1, t = 0;

    function resize() {
      const rect = canvas.parentElement.getBoundingClientRect();
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = Math.max(300, rect.width);
      h = Math.max(110, rect.height);
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function drawFrame() {
      ctx.clearRect(0, 0, w, h);

      // Subtle horizontal grid lines
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
      ctx.lineWidth = 1;
      for (let i = 1; i <= 3; i++) {
        const gy = (h / 4) * i;
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.lineTo(w, gy);
        ctx.stroke();
      }

      // Oscillating translucent bars across the bottom
      const bars = 32;
      const bw = w / bars;
      for (let i = 0; i < bars; i++) {
        const wave = Math.sin(t * 1.4 + i * 0.42) * 0.5 + Math.cos(t * 0.9 - i * 0.25) * 0.5;
        const bh = Math.max(10, (0.24 + 0.18 * wave) * h);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
        ctx.fillRect(i * bw + bw * 0.22, h - bh, bw * 0.56, bh);
      }

      // Two continuously flowing trend lines + area fills (neon boost in Dark Mode)
      const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
      const drawTrend = (amp, freq, speed, baseY, stroke, fillTop, showNodes) => {
        const pts = [];
        const step = 18;
        for (let x = 0; x <= w + step; x += step) {
          const y = baseY - (Math.sin(x * freq - t * speed) * amp + Math.cos(x * freq * 0.55 + t * speed * 0.7) * (amp * 0.45));
          pts.push([x, y]);
        }
        ctx.beginPath();
        pts.forEach(([x, y], idx) => (idx === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
        ctx.strokeStyle = stroke;
        ctx.lineWidth = isDark ? 2.6 : 2.2;
        ctx.shadowColor = stroke;
        ctx.shadowBlur = isDark ? 20 : 10;
        ctx.stroke();
        ctx.shadowBlur = 0;

        // Area gradient under line
        const grad = ctx.createLinearGradient(0, baseY - amp * 1.5, 0, h);
        grad.addColorStop(0, fillTop);
        grad.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.lineTo(w + step, h);
        ctx.lineTo(0, h);
        ctx.closePath();
        ctx.fillStyle = grad;
        ctx.fill();

        if (showNodes) {
          for (let i = 3; i < pts.length; i += 6) {
            const [nx, ny] = pts[i];
            const pulse = 2.5 + Math.sin(t * 3 + i) * 1.1;
            ctx.beginPath();
            ctx.arc(nx, ny, pulse, 0, Math.PI * 2);
            ctx.fillStyle = isDark ? '#67e8f9' : '#ffffff';
            ctx.shadowColor = '#22d3ee';
            ctx.shadowBlur = isDark ? 14 : 0;
            ctx.fill();
            ctx.shadowBlur = 0;
          }
        }
      };

      drawTrend(h * 0.16, 0.0085, 1.35, h * 0.58, isDark ? 'rgba(52, 211, 153, 0.85)' : 'rgba(110, 231, 183, 0.55)', isDark ? 'rgba(52, 211, 153, 0.24)' : 'rgba(110, 231, 183, 0.16)', false);
      drawTrend(h * 0.19, 0.0065, 1.85, h * 0.52, isDark ? 'rgba(34, 211, 238, 0.95)' : 'rgba(165, 243, 252, 0.78)', isDark ? 'rgba(34, 211, 238, 0.30)' : 'rgba(165, 243, 252, 0.22)', true);

      if (!reduced) {
        t += 0.018;
        requestAnimationFrame(drawFrame);
      }
    }

    resize();
    window.addEventListener('resize', resize);
    if (window.ResizeObserver) {
      new ResizeObserver(resize).observe(canvas.parentElement);
    }
    drawFrame();
  }

  document.addEventListener('DOMContentLoaded', () => {
    const savedTheme = localStorage.getItem('nrmart_theme');
    if (savedTheme === 'dark') {
      document.documentElement.setAttribute('data-theme', 'dark');
      $('theme-icon').setAttribute('data-lucide', 'sun');
    }
    refreshIcons();
    initEvents();
    initAuth();
    initHeroCanvas();
  });
})();
