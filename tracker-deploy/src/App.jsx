import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import {
  Chart as ChartJS, ArcElement, LineElement, BarElement, PointElement,
  LineController, PieController, BarController, DoughnutController,
  CategoryScale, LinearScale, TimeScale,
  Title, Tooltip, Legend, Filler
} from "chart.js";
import _ from "lodash";
import { loadData, saveData } from "./storage.js";
import { initFirebase } from "./firebase.js";

// ─── Register Chart.js ───
ChartJS.register(
  ArcElement, LineElement, BarElement, PointElement,
  LineController, PieController, BarController, DoughnutController,
  CategoryScale, LinearScale, TimeScale,
  Title, Tooltip, Legend, Filler
);

// ─── Init Firebase (non-blocking) ───
initFirebase();

// ─── Storage Keys ───
const STORAGE_KEYS = {
  expenses: "tracker-expenses",
  incomes: "tracker-incomes",
  weights: "tracker-weights",
  budgets: "tracker-budgets",
  categories: "tracker-categories",
  incomeCategories: "tracker-income-categories",
  recurring: "tracker-recurring",
  settings: "tracker-settings",
  archives: "tracker-archives",
};

// ─── Constants ───
const DEFAULT_EXPENSE_CATS = ["Makan/Jajan", "Transport", "Groceries", "Entertainment", "Health", "Shopping", "Bills", "Mischa", "Other"];
const DEFAULT_INCOME_CATS = ["Love Box", "Padel Box", "Swim Movement", "Freelance", "Other"];
const DEFAULT_BUDGETS = { "Makan/Jajan": 1500000, "Mischa": 500000 };
const DEFAULT_RECURRING = [
  { id: "r1", name: "Apartemen", amount: 2500000, category: "Bills", day: 1, active: true, endDate: null },
  { id: "r2", name: "Cicilan (mobil+hp)", amount: 2500000, category: "Bills", day: 1, active: true, endDate: "2026-09-30" },
  { id: "r3", name: "Yup Loan", amount: 1000000, category: "Bills", day: 1, active: true, endDate: null },
];

const PASTEL = {
  rose: "#f9a8c9", peach: "#ffcba4", lemon: "#fff3b0", mint: "#b8f0d8",
  sky: "#a8d8ea", lilac: "#d4a5e5", coral: "#ff8a80", sage: "#c1d9af",
  lavender: "#b8b5e6", blush: "#ffc1cc",
};
const CHART_COLORS = Object.values(PASTEL);

// ─── NLP Parser ───
function parseInput(text) {
  const lower = text.toLowerCase().trim();
  const isIncome = /^(income|pemasukan|terima|dapet|dapat|gaji|bayaran|masuk)\s/i.test(lower) || /income/i.test(lower);

  // Extract amount
  let amount = 0;
  const amountPatterns = [
    { regex: /(\d+(?:[.,]\d+)?)\s*(?:jt|juta)/i, mult: 1000000 },
    { regex: /(\d+(?:[.,]\d+)?)\s*(?:rb|ribu|k)/i, mult: 1000 },
    { regex: /(\d{4,})/i, mult: 1 },
    { regex: /(\d+(?:[.,]\d+)?)/i, mult: 1 },
  ];
  for (const { regex, mult } of amountPatterns) {
    const m = lower.match(regex);
    if (m) {
      amount = parseFloat(m[1].replace(",", ".")) * mult;
      break;
    }
  }

  // Guess category from keywords
  const catKeywords = {
    "Makan/Jajan": ["makan", "jajan", "nasi", "kopi", "coffee", "snack", "lunch", "dinner", "breakfast", "sarapan", "boba", "ayam", "bakso", "mie", "sate", "warteg", "resto", "cafe"],
    "Transport": ["grab", "gojek", "bensin", "parkir", "tol", "transport", "ojek", "taxi", "uber"],
    "Groceries": ["groceries", "belanja", "supermarket", "indomaret", "alfamart"],
    "Entertainment": ["nonton", "film", "game", "spotify", "netflix", "youtube", "hiburan"],
    "Health": ["obat", "dokter", "gym", "vitamin", "apotek", "health"],
    "Shopping": ["beli", "baju", "sepatu", "celana", "shopping", "online"],
    "Bills": ["listrik", "air", "wifi", "pulsa", "tagihan", "sewa"],
    "Mischa": ["mischa"],
    "Love Box": ["lovebox", "love box", "wedding", "nikahan", "manggung"],
    "Padel Box": ["padel"],
    "Swim Movement": ["swim", "les renang", "swimming", "murid"],
    "Freelance": ["freelance", "project", "proyek", "klien"],
  };

  let category = isIncome ? "Other" : "Other";
  const cleanText = lower.replace(/\d+(?:[.,]\d+)?\s*(?:jt|juta|rb|ribu|k)?/gi, "").trim();
  for (const [cat, keywords] of Object.entries(catKeywords)) {
    if (keywords.some(k => cleanText.includes(k))) {
      category = cat;
      break;
    }
  }

  // Clean description
  let description = text.replace(/^(income|pemasukan|terima|dapet|dapat|expense|pengeluaran|habis|bayar)\s+/i, "").trim();

  return { amount, category, description, isIncome };
}

// ─── Format Helpers ───
const fmtIDR = (n) => new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 }).format(n);
const fmtShort = (n) => n >= 1000000 ? `${(n / 1000000).toFixed(1)}jt` : n >= 1000 ? `${(n / 1000).toFixed(0)}rb` : `${n}`;
const today = () => new Date().toISOString().slice(0, 10);
const monthKey = (d) => d.slice(0, 7);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

// ─── Chart Component ───
function ChartCanvas({ type, data, options, height = 200 }) {
  const canvasRef = useRef(null);
  const chartRef = useRef(null);

  useEffect(() => {
    if (!canvasRef.current) return;
    if (chartRef.current) chartRef.current.destroy();
    const ctx = canvasRef.current.getContext("2d");
    chartRef.current = new ChartJS(ctx, { type, data, options: { ...options, responsive: true, maintainAspectRatio: false } });
    return () => { if (chartRef.current) chartRef.current.destroy(); };
  }, [type, JSON.stringify(data), JSON.stringify(options)]);

  return <canvas ref={canvasRef} style={{ width: "100%", height: `${height}px` }} />;
}

// ─── Main App ───
export default function App() {
  const [tab, setTab] = useState("expense");
  const [dark, setDark] = useState(false);
  const [input, setInput] = useState("");
  const [expenses, setExpenses] = useState([]);
  const [incomes, setIncomes] = useState([]);
  const [weights, setWeights] = useState([]);
  const [budgets, setBudgets] = useState(DEFAULT_BUDGETS);
  const [expenseCats, setExpenseCats] = useState(DEFAULT_EXPENSE_CATS);
  const [incomeCats, setIncomeCats] = useState(DEFAULT_INCOME_CATS);
  const [recurring, setRecurring] = useState(DEFAULT_RECURRING);
  const [loaded, setLoaded] = useState(false);
  const [editItem, setEditItem] = useState(null);
  const [showAddCat, setShowAddCat] = useState(false);
  const [newCat, setNewCat] = useState("");
  const [weightInput, setWeightInput] = useState("");
  const [weightNote, setWeightNote] = useState("");
  const [currentMonth, setCurrentMonth] = useState(monthKey(today()));
  const [toast, setToast] = useState(null);
  const [editBudget, setEditBudget] = useState(null);
  const [budgetAmt, setBudgetAmt] = useState("");
  const [showRecurring, setShowRecurring] = useState(false);
  const [chartPeriod, setChartPeriod] = useState("monthly");
  const inputRef = useRef(null);

  const showToast = useCallback((msg, type = "success") => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 2500);
  }, []);

  // ─── Load all data ───
  useEffect(() => {
    (async () => {
      const [e, i, w, b, ec, ic, r, s] = await Promise.all([
        loadData(STORAGE_KEYS.expenses, []),
        loadData(STORAGE_KEYS.incomes, []),
        loadData(STORAGE_KEYS.weights, []),
        loadData(STORAGE_KEYS.budgets, DEFAULT_BUDGETS),
        loadData(STORAGE_KEYS.categories, DEFAULT_EXPENSE_CATS),
        loadData(STORAGE_KEYS.incomeCategories, DEFAULT_INCOME_CATS),
        loadData(STORAGE_KEYS.recurring, DEFAULT_RECURRING),
        loadData(STORAGE_KEYS.settings, { dark: false }),
      ]);
      setExpenses(e); setIncomes(i); setWeights(w); setBudgets(b);
      setExpenseCats(ec); setIncomeCats(ic); setRecurring(r); setDark(s.dark);
      setLoaded(true);
    })();
  }, []);

  // ─── Auto-save ───
  useEffect(() => { if (loaded) saveData(STORAGE_KEYS.expenses, expenses); }, [expenses, loaded]);
  useEffect(() => { if (loaded) saveData(STORAGE_KEYS.incomes, incomes); }, [incomes, loaded]);
  useEffect(() => { if (loaded) saveData(STORAGE_KEYS.weights, weights); }, [weights, loaded]);
  useEffect(() => { if (loaded) saveData(STORAGE_KEYS.budgets, budgets); }, [budgets, loaded]);
  useEffect(() => { if (loaded) saveData(STORAGE_KEYS.categories, expenseCats); }, [expenseCats, loaded]);
  useEffect(() => { if (loaded) saveData(STORAGE_KEYS.incomeCategories, incomeCats); }, [incomeCats, loaded]);
  useEffect(() => { if (loaded) saveData(STORAGE_KEYS.recurring, recurring); }, [recurring, loaded]);
  useEffect(() => { if (loaded) saveData(STORAGE_KEYS.settings, { dark }); }, [dark, loaded]);

  // ─── Check recurring expenses ───
  useEffect(() => {
    if (!loaded) return;
    const now = new Date();
    const mk = monthKey(today());
    recurring.forEach(r => {
      if (!r.active) return;
      if (r.endDate && new Date(r.endDate) < now) return;
      const alreadyAdded = expenses.some(e => e.recurringId === r.id && monthKey(e.date) === mk);
      if (!alreadyAdded) {
        const newExp = {
          id: uid(), description: r.name, amount: r.amount, category: r.category,
          date: `${mk}-01`, recurringId: r.id, isRecurring: true,
        };
        setExpenses(prev => [...prev, newExp]);
      }
    });
  }, [loaded, recurring]);

  // ─── Budget alerts ───
  const budgetAlerts = useMemo(() => {
    const alerts = [];
    const monthExpenses = expenses.filter(e => monthKey(e.date) === currentMonth);
    Object.entries(budgets).forEach(([cat, limit]) => {
      const spent = monthExpenses.filter(e => e.category === cat).reduce((s, e) => s + e.amount, 0);
      const pct = (spent / limit) * 100;
      if (pct >= 80) alerts.push({ cat, spent, limit, pct: Math.min(pct, 100) });
    });
    return alerts;
  }, [expenses, budgets, currentMonth]);

  // ─── Submit handler ───
  const handleSubmit = () => {
    if (!input.trim()) return;
    const parsed = parseInput(input);
    if (parsed.amount <= 0) { showToast("Ga bisa detect angkanya nih", "error"); return; }

    const isIncomeTab = tab === "income";
    const forceIncome = isIncomeTab || parsed.isIncome;

    const item = {
      id: uid(),
      description: parsed.description,
      amount: parsed.amount,
      category: parsed.category,
      date: today(),
    };

    if (forceIncome) {
      if (!incomeCats.includes(parsed.category)) item.category = "Other";
      setIncomes(prev => [item, ...prev]);
      showToast(`+${fmtShort(parsed.amount)} masuk! 💰`);
    } else {
      if (!expenseCats.includes(parsed.category)) item.category = "Other";
      setExpenses(prev => [item, ...prev]);
      showToast(`-${fmtShort(parsed.amount)} tercatat ✓`);
    }
    setInput("");
    inputRef.current?.focus();
  };

  // ─── Edit/Delete ───
  const handleDelete = (id, type) => {
    if (type === "expense") setExpenses(prev => prev.filter(e => e.id !== id));
    else setIncomes(prev => prev.filter(e => e.id !== id));
    setEditItem(null);
    showToast("Deleted ✓");
  };

  const handleSaveEdit = () => {
    if (!editItem) return;
    const { id, type, ...rest } = editItem;
    if (type === "expense") setExpenses(prev => prev.map(e => e.id === id ? { ...e, ...rest } : e));
    else setIncomes(prev => prev.map(e => e.id === id ? { ...e, ...rest } : e));
    setEditItem(null);
    showToast("Updated ✓");
  };

  // ─── Weight ───
  const handleWeightSubmit = () => {
    const w = parseFloat(weightInput);
    if (isNaN(w) || w < 30 || w > 200) { showToast("Input berat yang valid ya", "error"); return; }
    const existing = weights.findIndex(x => x.date === today());
    const entry = { date: today(), weight: w, note: weightNote };
    if (existing >= 0) setWeights(prev => prev.map((x, i) => i === existing ? entry : x));
    else setWeights(prev => [...prev, entry].sort((a, b) => a.date.localeCompare(b.date)));
    setWeightInput(""); setWeightNote("");
    showToast(`${w}kg recorded ✓`);
  };

  // ─── Category management ───
  const handleAddCategory = () => {
    if (!newCat.trim()) return;
    const isIncome = tab === "income" || tab === "settings";
    if (showAddCat === "income") {
      if (!incomeCats.includes(newCat)) setIncomeCats(prev => [...prev, newCat]);
    } else {
      if (!expenseCats.includes(newCat)) setExpenseCats(prev => [...prev, newCat]);
    }
    setNewCat(""); setShowAddCat(false);
    showToast("Category added ✓");
  };

  const handleDeleteCategory = (cat, type) => {
    if (type === "income") setIncomeCats(prev => prev.filter(c => c !== cat));
    else setExpenseCats(prev => prev.filter(c => c !== cat));
    showToast("Category removed");
  };

  // ─── Computed data ───
  const monthExpenses = useMemo(() => expenses.filter(e => monthKey(e.date) === currentMonth), [expenses, currentMonth]);
  const monthIncomes = useMemo(() => incomes.filter(e => monthKey(e.date) === currentMonth), [incomes, currentMonth]);
  const totalExpense = monthExpenses.reduce((s, e) => s + e.amount, 0);
  const totalIncome = monthIncomes.reduce((s, e) => s + e.amount, 0);

  const expenseByCategory = useMemo(() => {
    const grouped = _.groupBy(monthExpenses, "category");
    return Object.entries(grouped).map(([cat, items]) => ({
      category: cat, total: items.reduce((s, e) => s + e.amount, 0), count: items.length,
    })).sort((a, b) => b.total - a.total);
  }, [monthExpenses]);

  const incomeByCategory = useMemo(() => {
    const grouped = _.groupBy(monthIncomes, "category");
    return Object.entries(grouped).map(([cat, items]) => ({
      category: cat, total: items.reduce((s, e) => s + e.amount, 0), count: items.length,
    })).sort((a, b) => b.total - a.total);
  }, [monthIncomes]);

  // ─── Pie chart data ───
  const pieData = useMemo(() => ({
    labels: expenseByCategory.map(e => e.category),
    datasets: [{
      data: expenseByCategory.map(e => e.total),
      backgroundColor: CHART_COLORS.slice(0, expenseByCategory.length),
      borderWidth: 0,
      hoverOffset: 8,
    }],
  }), [expenseByCategory]);

  // ─── Trend chart data ───
  const trendData = useMemo(() => {
    const filtered = chartPeriod === "monthly"
      ? expenses.filter(e => monthKey(e.date) === currentMonth)
      : expenses;

    if (chartPeriod === "daily") {
      const grouped = _.groupBy(filtered.filter(e => monthKey(e.date) === currentMonth), "date");
      const days = Object.keys(grouped).sort();
      return {
        labels: days.map(d => d.slice(5)),
        datasets: [{
          label: "Spending",
          data: days.map(d => grouped[d].reduce((s, e) => s + e.amount, 0)),
          borderColor: PASTEL.coral,
          backgroundColor: PASTEL.coral + "33",
          fill: true, tension: 0.4, pointRadius: 4,
        }],
      };
    }

    // Monthly trend across all time
    const grouped = _.groupBy(filtered, e => monthKey(e.date));
    const months = Object.keys(grouped).sort();
    return {
      labels: months,
      datasets: [{
        label: "Spending",
        data: months.map(m => grouped[m].reduce((s, e) => s + e.amount, 0)),
        borderColor: PASTEL.coral,
        backgroundColor: PASTEL.coral + "33",
        fill: true, tension: 0.4, pointRadius: 4,
      }, {
        label: "Income",
        data: months.map(m => (incomes.filter(i => monthKey(i.date) === m).reduce((s, e) => s + e.amount, 0))),
        borderColor: PASTEL.mint,
        backgroundColor: PASTEL.mint + "33",
        fill: true, tension: 0.4, pointRadius: 4,
      }],
    };
  }, [expenses, incomes, currentMonth, chartPeriod]);

  // ─── Weight chart data ───
  const weightChartData = useMemo(() => {
    const recent = weights.slice(-30);
    return {
      labels: recent.map(w => w.date.slice(5)),
      datasets: [{
        label: "Weight (kg)",
        data: recent.map(w => w.weight),
        borderColor: PASTEL.sky,
        backgroundColor: PASTEL.sky + "33",
        fill: true, tension: 0.3, pointRadius: 5,
        pointBackgroundColor: PASTEL.sky,
      }],
    };
  }, [weights]);

  // ─── Month navigation ───
  const changeMonth = (dir) => {
    const [y, m] = currentMonth.split("-").map(Number);
    const d = new Date(y, m - 1 + dir, 1);
    setCurrentMonth(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
  };

  const monthLabel = useMemo(() => {
    const [y, m] = currentMonth.split("-");
    return new Date(y, m - 1).toLocaleDateString("id-ID", { month: "long", year: "numeric" });
  }, [currentMonth]);

  // ─── Share summary ───
  const generateSummary = () => {
    let text = `📊 *Weekly Summary - ${monthLabel}*\n\n`;
    text += `💸 Total Pengeluaran: ${fmtIDR(totalExpense)}\n`;
    text += `💰 Total Pemasukan: ${fmtIDR(totalIncome)}\n`;
    text += `📈 Net: ${fmtIDR(totalIncome - totalExpense)}\n\n`;
    text += `*Breakdown Pengeluaran:*\n`;
    expenseByCategory.forEach(e => { text += `• ${e.category}: ${fmtIDR(e.total)} (${e.count}x)\n`; });
    if (budgetAlerts.length > 0) {
      text += `\n⚠️ *Budget Alert:*\n`;
      budgetAlerts.forEach(a => { text += `• ${a.cat}: ${Math.round(a.pct)}% used\n`; });
    }
    if (weights.length > 0) {
      const latest = weights[weights.length - 1];
      text += `\n⚖️ Berat terakhir: ${latest.weight}kg`;
    }
    return text;
  };

  const handleShare = () => {
    const summary = generateSummary();
    if (navigator.share) {
      navigator.share({ title: "Expense Summary", text: summary });
    } else if (navigator.clipboard) {
      navigator.clipboard.writeText(summary);
      showToast("Summary copied! 📋");
    }
  };

  const handleWhatsAppShare = () => {
    const summary = generateSummary();
    const url = `https://wa.me/?text=${encodeURIComponent(summary)}`;
    window.open(url, "_blank");
  };

  // ─── Theme ───
  const t = dark ? {
    bg: "#0f0f14", card: "#1a1a24", card2: "#22222e", text: "#e8e8f0",
    sub: "#8888a0", border: "#2a2a3a", accent: PASTEL.lilac, input: "#1e1e2a",
    tabActive: PASTEL.lilac + "22", hover: "#2a2a3a",
  } : {
    bg: "#f8f5f0", card: "#ffffff", card2: "#faf8f5", text: "#2a2530",
    sub: "#8a8590", border: "#ede8e3", accent: PASTEL.rose, input: "#f5f0eb",
    tabActive: PASTEL.rose + "22", hover: "#f0ebe5",
  };

  if (!loaded) return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "center", height: "100vh", background: t.bg, color: t.text, fontFamily: "'DM Sans', sans-serif" }}>
      <div style={{ textAlign: "center" }}>
        <div style={{ fontSize: 32, marginBottom: 8 }}>💰</div>
        <div style={{ fontSize: 14, color: t.sub }}>Loading...</div>
      </div>
    </div>
  );

  return (
    <div style={{ minHeight: "100vh", background: t.bg, color: t.text, fontFamily: "'DM Sans', sans-serif", transition: "all 0.3s ease", maxWidth: 480, margin: "0 auto", position: "relative", paddingBottom: 80 }}>
      <link href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&family=Space+Mono:wght@400;700&display=swap" rel="stylesheet" />

      {/* Toast */}
      {toast && (
        <div style={{
          position: "fixed", top: 20, left: "50%", transform: "translateX(-50%)",
          background: toast.type === "error" ? "#ff6b6b" : dark ? "#2a2a3a" : "#2a2530",
          color: "#fff", padding: "10px 20px", borderRadius: 12, fontSize: 13,
          fontWeight: 500, zIndex: 999, boxShadow: "0 4px 20px rgba(0,0,0,0.2)",
          animation: "slideDown 0.3s ease",
        }}>
          {toast.msg}
        </div>
      )}

      {/* Header */}
      <div style={{ padding: "16px 20px 8px", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <div>
          <div style={{ fontSize: 20, fontWeight: 700, letterSpacing: -0.5 }}>💸 Tracker</div>
          <div style={{ fontSize: 11, color: t.sub, fontFamily: "'Space Mono', monospace" }}>chris' money & weight</div>
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <button onClick={handleWhatsAppShare} style={{ background: "#25D366", border: "none", borderRadius: 8, padding: "6px 10px", fontSize: 13, color: "#fff", cursor: "pointer", fontWeight: 600 }}>
            📤 WA
          </button>
          <button onClick={() => setDark(!dark)} style={{ background: t.card, border: `1px solid ${t.border}`, borderRadius: 8, padding: "6px 10px", fontSize: 16, cursor: "pointer" }}>
            {dark ? "☀️" : "🌙"}
          </button>
        </div>
      </div>

      {/* Month selector */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 16, padding: "4px 20px 12px" }}>
        <button onClick={() => changeMonth(-1)} style={{ background: "none", border: "none", color: t.sub, fontSize: 18, cursor: "pointer", padding: 4 }}>◀</button>
        <span style={{ fontSize: 14, fontWeight: 600, fontFamily: "'Space Mono', monospace" }}>{monthLabel}</span>
        <button onClick={() => changeMonth(1)} style={{ background: "none", border: "none", color: t.sub, fontSize: 18, cursor: "pointer", padding: 4 }}>▶</button>
      </div>

      {/* Summary Cards */}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, padding: "0 16px 12px" }}>
        <div style={{ background: `linear-gradient(135deg, ${PASTEL.coral}22, ${PASTEL.peach}22)`, border: `1px solid ${PASTEL.coral}33`, borderRadius: 14, padding: "12px 14px" }}>
          <div style={{ fontSize: 10, color: t.sub, textTransform: "uppercase", letterSpacing: 1, marginBottom: 4 }}>Pengeluaran</div>
          <div style={{ fontSize: 18, fontWeight: 700, fontFamily: "'Space Mono', monospace", color: PASTEL.coral }}>{fmtShort(totalExpense)}</div>
        </div>
        <div style={{ background: `linear-gradient(135deg, ${PASTEL.mint}22, ${PASTEL.sage}22)`, border: `1px solid ${PASTEL.mint}33`, borderRadius: 14, padding: "12px 14px" }}>
          <div style={{ fontSize: 10, color: t.sub, textTransform: "uppercase", letterSpacing: 1, marginBottom: 4 }}>Pemasukan</div>
          <div style={{ fontSize: 18, fontWeight: 700, fontFamily: "'Space Mono', monospace", color: dark ? PASTEL.mint : "#3a9a6a" }}>{fmtShort(totalIncome)}</div>
        </div>
      </div>

      {/* Budget Alerts */}
      {budgetAlerts.length > 0 && tab === "expense" && (
        <div style={{ padding: "0 16px 8px" }}>
          {budgetAlerts.map(a => (
            <div key={a.cat} style={{ background: `${PASTEL.coral}15`, border: `1px solid ${PASTEL.coral}33`, borderRadius: 10, padding: "8px 12px", marginBottom: 6, fontSize: 12 }}>
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}>
                <span>⚠️ {a.cat}</span>
                <span style={{ fontFamily: "'Space Mono', monospace", fontWeight: 600 }}>{Math.round(a.pct)}%</span>
              </div>
              <div style={{ background: t.border, borderRadius: 4, height: 4, overflow: "hidden" }}>
                <div style={{ width: `${Math.min(a.pct, 100)}%`, height: "100%", background: a.pct >= 100 ? "#ff4444" : PASTEL.coral, borderRadius: 4, transition: "width 0.5s ease" }} />
              </div>
              <div style={{ fontSize: 10, color: t.sub, marginTop: 3 }}>{fmtShort(a.spent)} / {fmtShort(a.limit)}</div>
            </div>
          ))}
        </div>
      )}

      {/* Input */}
      {(tab === "expense" || tab === "income") && (
        <div style={{ padding: "0 16px 12px" }}>
          <div style={{ display: "flex", gap: 8 }}>
            <input
              ref={inputRef}
              value={input}
              onChange={e => setInput(e.target.value)}
              onKeyDown={e => e.key === "Enter" && handleSubmit()}
              placeholder={tab === "income" ? 'cth: "income swim 2jt"' : 'cth: "habis makan 50rb"'}
              style={{
                flex: 1, background: t.input, border: `1px solid ${t.border}`, borderRadius: 12,
                padding: "12px 14px", fontSize: 14, color: t.text, outline: "none",
                fontFamily: "'DM Sans', sans-serif", transition: "border 0.2s",
              }}
              onFocus={e => e.target.style.borderColor = t.accent}
              onBlur={e => e.target.style.borderColor = t.border}
            />
            <button onClick={handleSubmit} style={{
              background: tab === "income" ? PASTEL.mint : t.accent, border: "none", borderRadius: 12,
              padding: "0 18px", fontSize: 16, cursor: "pointer", color: dark ? "#0f0f14" : "#fff",
              fontWeight: 700, transition: "transform 0.1s",
            }}>
              +
            </button>
          </div>
        </div>
      )}

      {/* Tab Navigation */}
      <div style={{ display: "flex", padding: "0 16px 12px", gap: 4 }}>
        {[
          { key: "expense", icon: "💸", label: "Expense" },
          { key: "income", icon: "💰", label: "Income" },
          { key: "weight", icon: "⚖️", label: "Weight" },
          { key: "settings", icon: "⚙️", label: "Settings" },
        ].map(t2 => (
          <button key={t2.key} onClick={() => setTab(t2.key)} style={{
            flex: 1, background: tab === t2.key ? t.tabActive : "transparent",
            border: tab === t2.key ? `1px solid ${t.accent}44` : `1px solid transparent`,
            borderRadius: 10, padding: "8px 4px", fontSize: 11, fontWeight: tab === t2.key ? 600 : 400,
            color: tab === t2.key ? t.accent : t.sub, cursor: "pointer",
            fontFamily: "'DM Sans', sans-serif", transition: "all 0.2s",
          }}>
            <div style={{ fontSize: 16 }}>{t2.icon}</div>
            {t2.label}
          </button>
        ))}
      </div>

      {/* ═══ EXPENSE TAB ═══ */}
      {tab === "expense" && (
        <div style={{ padding: "0 16px" }}>
          {/* Pie Chart */}
          {expenseByCategory.length > 0 && (
            <div style={{ background: t.card, borderRadius: 16, padding: 16, marginBottom: 12, border: `1px solid ${t.border}` }}>
              <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 10 }}>Spending by Category</div>
              <div style={{ height: 200 }}>
                <ChartCanvas type="doughnut" data={pieData} options={{
                  cutout: "55%",
                  plugins: { legend: { position: "bottom", labels: { color: t.sub, font: { size: 10, family: "'DM Sans'" }, padding: 8, usePointStyle: true, pointStyle: "circle" } } },
                }} height={200} />
              </div>
            </div>
          )}

          {/* Trend Chart */}
          {monthExpenses.length > 0 && (
            <div style={{ background: t.card, borderRadius: 16, padding: 16, marginBottom: 12, border: `1px solid ${t.border}` }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
                <div style={{ fontSize: 13, fontWeight: 600 }}>Trend</div>
                <div style={{ display: "flex", gap: 4 }}>
                  {["daily", "monthly"].map(p => (
                    <button key={p} onClick={() => setChartPeriod(p)} style={{
                      background: chartPeriod === p ? t.accent + "22" : "transparent",
                      border: `1px solid ${chartPeriod === p ? t.accent + "44" : "transparent"}`,
                      borderRadius: 6, padding: "3px 8px", fontSize: 10, color: chartPeriod === p ? t.accent : t.sub,
                      cursor: "pointer", fontWeight: 500,
                    }}>
                      {p}
                    </button>
                  ))}
                </div>
              </div>
              <div style={{ height: 180 }}>
                <ChartCanvas type="line" data={trendData} options={{
                  plugins: { legend: { display: chartPeriod === "monthly", labels: { color: t.sub, font: { size: 10 }, usePointStyle: true } } },
                  scales: {
                    x: { ticks: { color: t.sub, font: { size: 9 } }, grid: { display: false } },
                    y: { ticks: { color: t.sub, font: { size: 9 }, callback: v => fmtShort(v) }, grid: { color: t.border + "55" } },
                  },
                }} height={180} />
              </div>
            </div>
          )}

          {/* Budget Progress */}
          {Object.keys(budgets).length > 0 && (
            <div style={{ background: t.card, borderRadius: 16, padding: 16, marginBottom: 12, border: `1px solid ${t.border}` }}>
              <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 10 }}>Budget</div>
              {Object.entries(budgets).map(([cat, limit]) => {
                const spent = monthExpenses.filter(e => e.category === cat).reduce((s, e) => s + e.amount, 0);
                const pct = Math.min((spent / limit) * 100, 100);
                return (
                  <div key={cat} style={{ marginBottom: 10 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, marginBottom: 3 }}>
                      <span>{cat}</span>
                      <span style={{ fontFamily: "'Space Mono', monospace", fontSize: 10 }}>{fmtShort(spent)} / {fmtShort(limit)}</span>
                    </div>
                    <div style={{ background: t.border, borderRadius: 4, height: 6, overflow: "hidden" }}>
                      <div style={{
                        width: `${pct}%`, height: "100%", borderRadius: 4, transition: "width 0.5s ease",
                        background: pct >= 100 ? "#ff4444" : pct >= 80 ? PASTEL.coral : PASTEL.mint,
                      }} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Category Breakdown */}
          <div style={{ background: t.card, borderRadius: 16, padding: 16, marginBottom: 12, border: `1px solid ${t.border}` }}>
            <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 10 }}>Category Breakdown</div>
            {expenseByCategory.length === 0 && <div style={{ fontSize: 12, color: t.sub, textAlign: "center", padding: 20 }}>Belum ada data bulan ini</div>}
            {expenseByCategory.map((e, i) => (
              <div key={e.category} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "8px 0", borderBottom: i < expenseByCategory.length - 1 ? `1px solid ${t.border}` : "none" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <div style={{ width: 8, height: 8, borderRadius: "50%", background: CHART_COLORS[i % CHART_COLORS.length] }} />
                  <span style={{ fontSize: 12 }}>{e.category}</span>
                  <span style={{ fontSize: 10, color: t.sub }}>({e.count}x)</span>
                </div>
                <span style={{ fontSize: 12, fontFamily: "'Space Mono', monospace", fontWeight: 600 }}>{fmtShort(e.total)}</span>
              </div>
            ))}
          </div>

          {/* Recent Expenses */}
          <div style={{ background: t.card, borderRadius: 16, padding: 16, marginBottom: 12, border: `1px solid ${t.border}` }}>
            <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 10 }}>Recent</div>
            {monthExpenses.slice(0, 20).map(e => (
              <div key={e.id} onClick={() => setEditItem({ ...e, type: "expense" })} style={{
                display: "flex", justifyContent: "space-between", alignItems: "center",
                padding: "10px 0", borderBottom: `1px solid ${t.border}`, cursor: "pointer",
                transition: "background 0.2s",
              }}>
                <div>
                  <div style={{ fontSize: 13, fontWeight: 500 }}>
                    {e.description}
                    {e.isRecurring && <span style={{ fontSize: 9, background: PASTEL.lilac + "33", color: PASTEL.lilac, padding: "1px 5px", borderRadius: 4, marginLeft: 6 }}>recurring</span>}
                  </div>
                  <div style={{ fontSize: 10, color: t.sub }}>{e.category} • {e.date.slice(5)}</div>
                </div>
                <div style={{ fontSize: 13, fontFamily: "'Space Mono', monospace", fontWeight: 600, color: PASTEL.coral }}>{fmtShort(e.amount)}</div>
              </div>
            ))}
            {monthExpenses.length === 0 && <div style={{ fontSize: 12, color: t.sub, textAlign: "center", padding: 20 }}>Kosong! 🎉</div>}
          </div>
        </div>
      )}

      {/* ═══ INCOME TAB ═══ */}
      {tab === "income" && (
        <div style={{ padding: "0 16px" }}>
          {/* Income by Category */}
          <div style={{ background: t.card, borderRadius: 16, padding: 16, marginBottom: 12, border: `1px solid ${t.border}` }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
              <div style={{ fontSize: 13, fontWeight: 600 }}>Income Sources</div>
              <button onClick={() => setShowAddCat("income")} style={{ background: PASTEL.mint + "22", border: `1px solid ${PASTEL.mint}44`, borderRadius: 6, padding: "3px 8px", fontSize: 10, color: dark ? PASTEL.mint : "#3a9a6a", cursor: "pointer" }}>+ Category</button>
            </div>
            {incomeByCategory.length === 0 && <div style={{ fontSize: 12, color: t.sub, textAlign: "center", padding: 20 }}>Belum ada income bulan ini</div>}
            {incomeByCategory.map((e, i) => (
              <div key={e.category} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "8px 0", borderBottom: i < incomeByCategory.length - 1 ? `1px solid ${t.border}` : "none" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <div style={{ width: 8, height: 8, borderRadius: "50%", background: CHART_COLORS[i % CHART_COLORS.length] }} />
                  <span style={{ fontSize: 12 }}>{e.category}</span>
                </div>
                <span style={{ fontSize: 12, fontFamily: "'Space Mono', monospace", fontWeight: 600, color: dark ? PASTEL.mint : "#3a9a6a" }}>{fmtShort(e.total)}</span>
              </div>
            ))}
          </div>

          {/* Income Pie */}
          {incomeByCategory.length > 0 && (
            <div style={{ background: t.card, borderRadius: 16, padding: 16, marginBottom: 12, border: `1px solid ${t.border}` }}>
              <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 10 }}>Income Distribution</div>
              <div style={{ height: 200 }}>
                <ChartCanvas type="doughnut" data={{
                  labels: incomeByCategory.map(e => e.category),
                  datasets: [{ data: incomeByCategory.map(e => e.total), backgroundColor: CHART_COLORS, borderWidth: 0 }],
                }} options={{
                  cutout: "55%",
                  plugins: { legend: { position: "bottom", labels: { color: t.sub, font: { size: 10 }, usePointStyle: true, pointStyle: "circle" } } },
                }} height={200} />
              </div>
            </div>
          )}

          {/* Recent Income */}
          <div style={{ background: t.card, borderRadius: 16, padding: 16, marginBottom: 12, border: `1px solid ${t.border}` }}>
            <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 10 }}>Recent Income</div>
            {monthIncomes.map(e => (
              <div key={e.id} onClick={() => setEditItem({ ...e, type: "income" })} style={{
                display: "flex", justifyContent: "space-between", alignItems: "center",
                padding: "10px 0", borderBottom: `1px solid ${t.border}`, cursor: "pointer",
              }}>
                <div>
                  <div style={{ fontSize: 13, fontWeight: 500 }}>{e.description}</div>
                  <div style={{ fontSize: 10, color: t.sub }}>{e.category} • {e.date.slice(5)}</div>
                </div>
                <div style={{ fontSize: 13, fontFamily: "'Space Mono', monospace", fontWeight: 600, color: dark ? PASTEL.mint : "#3a9a6a" }}>+{fmtShort(e.amount)}</div>
              </div>
            ))}
            {monthIncomes.length === 0 && <div style={{ fontSize: 12, color: t.sub, textAlign: "center", padding: 20 }}>Belum ada income</div>}
          </div>
        </div>
      )}

      {/* ═══ WEIGHT TAB ═══ */}
      {tab === "weight" && (
        <div style={{ padding: "0 16px" }}>
          {/* Weight Input */}
          <div style={{ background: t.card, borderRadius: 16, padding: 16, marginBottom: 12, border: `1px solid ${t.border}` }}>
            <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 10 }}>Log Weight</div>
            <div style={{ display: "flex", gap: 8, marginBottom: 8 }}>
              <input
                value={weightInput} onChange={e => setWeightInput(e.target.value)}
                placeholder="cth: 96.5" type="number" step="0.1"
                style={{ flex: 1, background: t.input, border: `1px solid ${t.border}`, borderRadius: 10, padding: "10px 12px", fontSize: 14, color: t.text, outline: "none", fontFamily: "'DM Sans'" }}
              />
              <span style={{ display: "flex", alignItems: "center", fontSize: 13, color: t.sub }}>kg</span>
            </div>
            <input
              value={weightNote} onChange={e => setWeightNote(e.target.value)}
              placeholder="Note (optional): 'makan bersih minggu ini'"
              style={{ width: "100%", boxSizing: "border-box", background: t.input, border: `1px solid ${t.border}`, borderRadius: 10, padding: "10px 12px", fontSize: 12, color: t.text, outline: "none", fontFamily: "'DM Sans'", marginBottom: 8 }}
            />
            <button onClick={handleWeightSubmit} style={{
              width: "100%", background: PASTEL.sky, border: "none", borderRadius: 10,
              padding: "10px", fontSize: 13, fontWeight: 600, cursor: "pointer", color: "#1a1a2e",
            }}>
              Record ⚖️
            </button>
          </div>

          {/* Weight Stats */}
          {weights.length > 0 && (
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8, marginBottom: 12 }}>
              {[
                { label: "Current", value: `${weights[weights.length - 1].weight}kg` },
                { label: "Target", value: "85kg" },
                { label: "To Go", value: `${(weights[weights.length - 1].weight - 85).toFixed(1)}kg` },
              ].map(s => (
                <div key={s.label} style={{ background: t.card, borderRadius: 12, padding: "10px", textAlign: "center", border: `1px solid ${t.border}` }}>
                  <div style={{ fontSize: 9, color: t.sub, textTransform: "uppercase", letterSpacing: 0.5 }}>{s.label}</div>
                  <div style={{ fontSize: 16, fontWeight: 700, fontFamily: "'Space Mono', monospace", marginTop: 2 }}>{s.value}</div>
                </div>
              ))}
            </div>
          )}

          {/* Weight Chart */}
          {weights.length > 1 && (
            <div style={{ background: t.card, borderRadius: 16, padding: 16, marginBottom: 12, border: `1px solid ${t.border}` }}>
              <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 10 }}>Weight Trend</div>
              <div style={{ height: 200 }}>
                <ChartCanvas type="line" data={weightChartData} options={{
                  plugins: { legend: { display: false } },
                  scales: {
                    x: { ticks: { color: t.sub, font: { size: 9 } }, grid: { display: false } },
                    y: { ticks: { color: t.sub, font: { size: 9 } }, grid: { color: t.border + "55" }, suggestedMin: 83, suggestedMax: 100 },
                  },
                }} height={200} />
              </div>
            </div>
          )}

          {/* Weight History */}
          <div style={{ background: t.card, borderRadius: 16, padding: 16, marginBottom: 12, border: `1px solid ${t.border}` }}>
            <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 10 }}>History</div>
            {weights.slice().reverse().slice(0, 14).map((w, i) => {
              const prev = weights[weights.length - 1 - i - 1];
              const diff = prev ? (w.weight - prev.weight).toFixed(1) : null;
              return (
                <div key={w.date} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "8px 0", borderBottom: `1px solid ${t.border}` }}>
                  <div>
                    <span style={{ fontSize: 12 }}>{w.date.slice(5)}</span>
                    {w.note && <span style={{ fontSize: 10, color: t.sub, marginLeft: 8 }}>— {w.note}</span>}
                  </div>
                  <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                    {diff && (
                      <span style={{ fontSize: 10, fontFamily: "'Space Mono'", color: parseFloat(diff) <= 0 ? PASTEL.mint : PASTEL.coral }}>
                        {parseFloat(diff) > 0 ? "+" : ""}{diff}
                      </span>
                    )}
                    <span style={{ fontSize: 13, fontFamily: "'Space Mono', monospace", fontWeight: 600 }}>{w.weight}</span>
                  </div>
                </div>
              );
            })}
            {weights.length === 0 && <div style={{ fontSize: 12, color: t.sub, textAlign: "center", padding: 20 }}>Belum ada data berat</div>}
          </div>

          {/* Correlation insight */}
          {weights.length >= 7 && (
            <div style={{ background: `${PASTEL.sky}15`, border: `1px solid ${PASTEL.sky}33`, borderRadius: 14, padding: 14, marginBottom: 12, fontSize: 12 }}>
              <div style={{ fontWeight: 600, marginBottom: 4 }}>💡 Insight</div>
              {(() => {
                const last7 = weights.slice(-7);
                const trend = last7[last7.length - 1].weight - last7[0].weight;
                const weekExpenses = monthExpenses.filter(e => e.category === "Makan/Jajan");
                const weekJajan = weekExpenses.reduce((s, e) => s + e.amount, 0);
                if (trend < 0) return <span>Berat turun {Math.abs(trend).toFixed(1)}kg minggu ini! {weekJajan < 1000000 ? "Jajan terkontrol — keep it up 💪" : "Good progress meskipun jajan agak tinggi"}</span>;
                if (trend > 0) return <span>Berat naik {trend.toFixed(1)}kg minggu ini. {weekJajan > 1000000 ? "Jajan agak tinggi nih, coba kurangin dikit 👀" : "Coba cek portion size & protein intake"}</span>;
                return <span>Berat stabil minggu ini. Konsisten aja terus!</span>;
              })()}
            </div>
          )}
        </div>
      )}

      {/* ═══ SETTINGS TAB ═══ */}
      {tab === "settings" && (
        <div style={{ padding: "0 16px" }}>
          {/* Budget Settings */}
          <div style={{ background: t.card, borderRadius: 16, padding: 16, marginBottom: 12, border: `1px solid ${t.border}` }}>
            <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 10 }}>Budget per Category</div>
            {expenseCats.map(cat => (
              <div key={cat} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "8px 0", borderBottom: `1px solid ${t.border}` }}>
                <span style={{ fontSize: 12 }}>{cat}</span>
                <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                  <span style={{ fontSize: 11, fontFamily: "'Space Mono'", color: t.sub }}>
                    {budgets[cat] ? fmtShort(budgets[cat]) : "—"}
                  </span>
                  <button onClick={() => { setEditBudget(cat); setBudgetAmt(budgets[cat] || ""); }} style={{ background: t.input, border: `1px solid ${t.border}`, borderRadius: 6, padding: "2px 8px", fontSize: 10, color: t.sub, cursor: "pointer" }}>
                    edit
                  </button>
                </div>
              </div>
            ))}
          </div>

          {/* Category Management */}
          <div style={{ background: t.card, borderRadius: 16, padding: 16, marginBottom: 12, border: `1px solid ${t.border}` }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
              <div style={{ fontSize: 13, fontWeight: 600 }}>Expense Categories</div>
              <button onClick={() => setShowAddCat("expense")} style={{ background: t.accent + "22", border: `1px solid ${t.accent}44`, borderRadius: 6, padding: "3px 8px", fontSize: 10, color: t.accent, cursor: "pointer" }}>+ Add</button>
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
              {expenseCats.map(c => (
                <div key={c} style={{ background: t.input, borderRadius: 8, padding: "4px 10px", fontSize: 11, display: "flex", alignItems: "center", gap: 4 }}>
                  {c}
                  {!["Other"].includes(c) && (
                    <button onClick={() => handleDeleteCategory(c, "expense")} style={{ background: "none", border: "none", color: t.sub, cursor: "pointer", fontSize: 12, padding: 0, lineHeight: 1 }}>×</button>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div style={{ background: t.card, borderRadius: 16, padding: 16, marginBottom: 12, border: `1px solid ${t.border}` }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
              <div style={{ fontSize: 13, fontWeight: 600 }}>Income Categories</div>
              <button onClick={() => setShowAddCat("income")} style={{ background: PASTEL.mint + "22", border: `1px solid ${PASTEL.mint}44`, borderRadius: 6, padding: "3px 8px", fontSize: 10, color: dark ? PASTEL.mint : "#3a9a6a", cursor: "pointer" }}>+ Add</button>
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
              {incomeCats.map(c => (
                <div key={c} style={{ background: t.input, borderRadius: 8, padding: "4px 10px", fontSize: 11, display: "flex", alignItems: "center", gap: 4 }}>
                  {c}
                  {!["Other"].includes(c) && (
                    <button onClick={() => handleDeleteCategory(c, "income")} style={{ background: "none", border: "none", color: t.sub, cursor: "pointer", fontSize: 12, padding: 0, lineHeight: 1 }}>×</button>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Recurring Expenses */}
          <div style={{ background: t.card, borderRadius: 16, padding: 16, marginBottom: 12, border: `1px solid ${t.border}` }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
              <div style={{ fontSize: 13, fontWeight: 600 }}>Recurring Expenses</div>
              <button onClick={() => setShowRecurring(!showRecurring)} style={{ background: t.input, border: `1px solid ${t.border}`, borderRadius: 6, padding: "3px 8px", fontSize: 10, color: t.sub, cursor: "pointer" }}>
                {showRecurring ? "hide" : "show"}
              </button>
            </div>
            {showRecurring && recurring.map(r => (
              <div key={r.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "8px 0", borderBottom: `1px solid ${t.border}` }}>
                <div>
                  <div style={{ fontSize: 12, fontWeight: 500 }}>{r.name}</div>
                  <div style={{ fontSize: 10, color: t.sub }}>
                    {r.endDate ? `ends ${r.endDate}` : "ongoing"}
                  </div>
                </div>
                <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                  <span style={{ fontSize: 12, fontFamily: "'Space Mono'", fontWeight: 600 }}>{fmtShort(r.amount)}</span>
                  <button onClick={() => setRecurring(prev => prev.map(x => x.id === r.id ? { ...x, active: !x.active } : x))} style={{
                    background: r.active ? PASTEL.mint + "22" : t.input,
                    border: `1px solid ${r.active ? PASTEL.mint + "44" : t.border}`,
                    borderRadius: 6, padding: "2px 8px", fontSize: 9, cursor: "pointer",
                    color: r.active ? (dark ? PASTEL.mint : "#3a9a6a") : t.sub,
                  }}>
                    {r.active ? "on" : "off"}
                  </button>
                </div>
              </div>
            ))}
          </div>

          {/* Share */}
          <div style={{ background: t.card, borderRadius: 16, padding: 16, marginBottom: 12, border: `1px solid ${t.border}` }}>
            <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 10 }}>Share & Export</div>
            <div style={{ display: "flex", gap: 8 }}>
              <button onClick={handleShare} style={{ flex: 1, background: t.input, border: `1px solid ${t.border}`, borderRadius: 10, padding: "10px", fontSize: 12, cursor: "pointer", color: t.text, fontWeight: 500 }}>
                📋 Copy Summary
              </button>
              <button onClick={handleWhatsAppShare} style={{ flex: 1, background: "#25D366", border: "none", borderRadius: 10, padding: "10px", fontSize: 12, cursor: "pointer", color: "#fff", fontWeight: 500 }}>
                📤 WhatsApp
              </button>
            </div>
          </div>

          {/* Data Stats */}
          <div style={{ background: t.card, borderRadius: 16, padding: 16, marginBottom: 12, border: `1px solid ${t.border}` }}>
            <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 10 }}>Data</div>
            <div style={{ fontSize: 11, color: t.sub, lineHeight: 1.8 }}>
              Total entries: {expenses.length + incomes.length}<br />
              Expenses: {expenses.length} records<br />
              Income: {incomes.length} records<br />
              Weight: {weights.length} records
            </div>
            <button onClick={() => {
              if (confirm("Reset ALL data? This cannot be undone.")) {
                setExpenses([]); setIncomes([]); setWeights([]);
                setBudgets(DEFAULT_BUDGETS); setExpenseCats(DEFAULT_EXPENSE_CATS);
                setIncomeCats(DEFAULT_INCOME_CATS); setRecurring(DEFAULT_RECURRING);
                showToast("All data reset");
              }
            }} style={{
              marginTop: 10, width: "100%", background: "#ff4444" + "15", border: `1px solid #ff444444`,
              borderRadius: 10, padding: "8px", fontSize: 12, cursor: "pointer", color: "#ff6666",
            }}>
              🗑 Reset All Data
            </button>
          </div>
        </div>
      )}

      {/* ═══ EDIT MODAL ═══ */}
      {editItem && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.5)", zIndex: 100, display: "flex", alignItems: "flex-end", justifyContent: "center" }} onClick={() => setEditItem(null)}>
          <div style={{ background: t.card, borderRadius: "20px 20px 0 0", padding: 20, width: "100%", maxWidth: 480, maxHeight: "70vh", overflowY: "auto" }} onClick={e => e.stopPropagation()}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
              <div style={{ fontSize: 15, fontWeight: 600 }}>Edit {editItem.type === "income" ? "Income" : "Expense"}</div>
              <button onClick={() => setEditItem(null)} style={{ background: "none", border: "none", fontSize: 20, color: t.sub, cursor: "pointer" }}>×</button>
            </div>

            <div style={{ marginBottom: 12 }}>
              <label style={{ fontSize: 11, color: t.sub, display: "block", marginBottom: 4 }}>Description</label>
              <input value={editItem.description} onChange={e => setEditItem(prev => ({ ...prev, description: e.target.value }))}
                style={{ width: "100%", boxSizing: "border-box", background: t.input, border: `1px solid ${t.border}`, borderRadius: 10, padding: "10px 12px", fontSize: 13, color: t.text, outline: "none" }} />
            </div>

            <div style={{ marginBottom: 12 }}>
              <label style={{ fontSize: 11, color: t.sub, display: "block", marginBottom: 4 }}>Amount</label>
              <input type="number" value={editItem.amount} onChange={e => setEditItem(prev => ({ ...prev, amount: parseFloat(e.target.value) || 0 }))}
                style={{ width: "100%", boxSizing: "border-box", background: t.input, border: `1px solid ${t.border}`, borderRadius: 10, padding: "10px 12px", fontSize: 13, color: t.text, outline: "none" }} />
            </div>

            <div style={{ marginBottom: 12 }}>
              <label style={{ fontSize: 11, color: t.sub, display: "block", marginBottom: 4 }}>Category</label>
              <select value={editItem.category} onChange={e => setEditItem(prev => ({ ...prev, category: e.target.value }))}
                style={{ width: "100%", background: t.input, border: `1px solid ${t.border}`, borderRadius: 10, padding: "10px 12px", fontSize: 13, color: t.text, outline: "none" }}>
                {(editItem.type === "income" ? incomeCats : expenseCats).map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>

            <div style={{ marginBottom: 16 }}>
              <label style={{ fontSize: 11, color: t.sub, display: "block", marginBottom: 4 }}>Date</label>
              <input type="date" value={editItem.date} onChange={e => setEditItem(prev => ({ ...prev, date: e.target.value }))}
                style={{ width: "100%", boxSizing: "border-box", background: t.input, border: `1px solid ${t.border}`, borderRadius: 10, padding: "10px 12px", fontSize: 13, color: t.text, outline: "none" }} />
            </div>

            <div style={{ display: "flex", gap: 8 }}>
              <button onClick={handleSaveEdit} style={{
                flex: 1, background: t.accent, border: "none", borderRadius: 12, padding: "12px",
                fontSize: 13, fontWeight: 600, cursor: "pointer", color: dark ? "#0f0f14" : "#fff",
              }}>
                Save
              </button>
              <button onClick={() => handleDelete(editItem.id, editItem.type)} style={{
                background: "#ff4444" + "22", border: `1px solid #ff444444`, borderRadius: 12,
                padding: "12px 16px", fontSize: 13, cursor: "pointer", color: "#ff6666",
              }}>
                🗑
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ═══ ADD CATEGORY MODAL ═══ */}
      {showAddCat && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.5)", zIndex: 100, display: "flex", alignItems: "center", justifyContent: "center" }} onClick={() => setShowAddCat(false)}>
          <div style={{ background: t.card, borderRadius: 16, padding: 20, width: "85%", maxWidth: 320 }} onClick={e => e.stopPropagation()}>
            <div style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>Add {showAddCat === "income" ? "Income" : "Expense"} Category</div>
            <input value={newCat} onChange={e => setNewCat(e.target.value)} onKeyDown={e => e.key === "Enter" && handleAddCategory()}
              placeholder="Category name" autoFocus
              style={{ width: "100%", boxSizing: "border-box", background: t.input, border: `1px solid ${t.border}`, borderRadius: 10, padding: "10px 12px", fontSize: 13, color: t.text, outline: "none", marginBottom: 12 }} />
            <button onClick={handleAddCategory} style={{
              width: "100%", background: t.accent, border: "none", borderRadius: 10, padding: "10px",
              fontSize: 13, fontWeight: 600, cursor: "pointer", color: dark ? "#0f0f14" : "#fff",
            }}>
              Add
            </button>
          </div>
        </div>
      )}

      {/* ═══ BUDGET EDIT MODAL ═══ */}
      {editBudget && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.5)", zIndex: 100, display: "flex", alignItems: "center", justifyContent: "center" }} onClick={() => setEditBudget(null)}>
          <div style={{ background: t.card, borderRadius: 16, padding: 20, width: "85%", maxWidth: 320 }} onClick={e => e.stopPropagation()}>
            <div style={{ fontSize: 15, fontWeight: 600, marginBottom: 4 }}>Budget: {editBudget}</div>
            <div style={{ fontSize: 11, color: t.sub, marginBottom: 12 }}>Set monthly limit (0 to remove)</div>
            <input type="number" value={budgetAmt} onChange={e => setBudgetAmt(e.target.value)}
              placeholder="e.g. 1500000" autoFocus
              style={{ width: "100%", boxSizing: "border-box", background: t.input, border: `1px solid ${t.border}`, borderRadius: 10, padding: "10px 12px", fontSize: 13, color: t.text, outline: "none", marginBottom: 12 }} />
            <button onClick={() => {
              const amt = parseInt(budgetAmt);
              if (amt > 0) setBudgets(prev => ({ ...prev, [editBudget]: amt }));
              else setBudgets(prev => { const n = { ...prev }; delete n[editBudget]; return n; });
              setEditBudget(null);
              showToast("Budget updated ✓");
            }} style={{
              width: "100%", background: t.accent, border: "none", borderRadius: 10, padding: "10px",
              fontSize: 13, fontWeight: 600, cursor: "pointer", color: dark ? "#0f0f14" : "#fff",
            }}>
              Save
            </button>
          </div>
        </div>
      )}

      {/* Keyframes */}
      <style>{`
        @keyframes slideDown {
          from { opacity: 0; transform: translate(-50%, -10px); }
          to { opacity: 1; transform: translate(-50%, 0); }
        }
        input::placeholder { color: ${t.sub}88; }
        * { -webkit-tap-highlight-color: transparent; }
        ::-webkit-scrollbar { width: 4px; }
        ::-webkit-scrollbar-thumb { background: ${t.border}; border-radius: 4px; }
      `}</style>
    </div>
  );
}
