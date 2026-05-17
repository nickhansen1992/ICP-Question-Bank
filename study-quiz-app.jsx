import { useState, useEffect, useRef } from "react";

// ─── FIREBASE CONFIG ────────────────────────────────────────────────────────
// Replace these with your own Firebase project values (see setup guide below)
const FIREBASE_CONFIG = {
  apiKey: "AIzaSyC0kANC9-XyjOOkyoYOQt-ivkiBE7X-uQE",
  authDomain: "icp-2603-question-bank.firebaseapp.com",
  projectId: "icp-2603-question-bank",
  storageBucket: "icp-2603-question-bank.firebasestorage.app",
};
const APP_PASSWORD = "frogs2603";

// ─── CONSTANTS ──────────────────────────────────────────────────────────────
const TAG_COLORS = [
  { bg: "#E6F1FB", text: "#0C447C", border: "#B5D4F4" },
  { bg: "#E1F5EE", text: "#085041", border: "#9FE1CB" },
  { bg: "#EEEDFE", text: "#3C3489", border: "#CECBF6" },
  { bg: "#FAECE7", text: "#712B13", border: "#F5C4B3" },
  { bg: "#EAF3DE", text: "#27500A", border: "#C0DD97" },
  { bg: "#FAEEDA", text: "#633806", border: "#FAC775" },
  { bg: "#FBEAF0", text: "#72243E", border: "#F4C0D1" },
  { bg: "#FCEBEB", text: "#791F1F", border: "#F7C1C1" },
];

const SAMPLE_QUESTIONS = [
  { question: "What is the time complexity of binary search?", answer: "O(log n) — each step halves the search space.", tags: ["Algorithms", "Data Structures"], author: "system", imageUrl: null },
  { question: "What does the CAP theorem state?", answer: "A distributed system can only guarantee two of three: Consistency, Availability, Partition tolerance.", tags: ["Distributed Systems", "Computer Science"], author: "system", imageUrl: null },
  { question: "What is a closure in JavaScript?", answer: "A function that retains access to its outer scope's variables even after the outer function has returned.", tags: ["JavaScript", "Programming"], author: "system", imageUrl: null },
  { question: "What is the difference between TCP and UDP?", answer: "TCP is connection-oriented, reliable, and ordered. UDP is connectionless, faster, but no delivery guarantees.", tags: ["Networking", "Computer Science"], author: "system", imageUrl: null },
];

// ─── HELPERS ────────────────────────────────────────────────────────────────
function getAllTags(questions) {
  const set = new Set();
  questions.forEach(q => (q.tags || []).forEach(t => set.add(t)));
  return [...set].sort();
}

function tagColor(tag, allTags) {
  const idx = allTags.indexOf(tag) % TAG_COLORS.length;
  return TAG_COLORS[Math.max(0, idx)];
}

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Spaced repetition: score per question (0 = new, +1 correct, -2 wrong, min 0)
// Lower score = higher priority in queue
function buildStudyQueue(questions, userProgress, selectedTags) {
  let pool = selectedTags.length === 0
    ? questions
    : questions.filter(q => (q.tags || []).some(t => selectedTags.includes(t)));
  const scored = pool.map(q => ({ ...q, _score: userProgress[q.id] ?? 0 }));
  const groups = {};
  scored.forEach(q => { (groups[q._score] = groups[q._score] || []).push(q); });
  return Object.keys(groups).sort((a, b) => Number(a) - Number(b)).flatMap(k => shuffle(groups[k]));
}

// ─── FIREBASE (loaded dynamically) ──────────────────────────────────────────
let db = null, fbStorage = null;

async function initFirebase() {
  if (db) return true;
  try {
    const { initializeApp, getApps } = await import("https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js");
    const fs = await import("https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js");
    const st = await import("https://www.gstatic.com/firebasejs/10.12.0/firebase-storage.js");
    const app = getApps().length ? getApps()[0] : initializeApp(FIREBASE_CONFIG);
    db = fs.getFirestore(app);
    fbStorage = st.getStorage(app);
    window._fs = fs;
    window._st = st;
    return true;
  } catch (e) { console.error("Firebase init error", e); return false; }
}

async function fbGetQuestions() {
  const { collection, getDocs } = window._fs;
  const snap = await getDocs(collection(db, "questions"));
  return snap.docs.map(d => ({ id: d.id, ...d.data() }));
}
async function fbAddQuestion(q) {
  const { collection, addDoc } = window._fs;
  const ref = await addDoc(collection(db, "questions"), q);
  return ref.id;
}
async function fbUpdateQuestion(id, data) {
  const { doc, updateDoc } = window._fs;
  await updateDoc(doc(db, "questions", id), data);
}
async function fbDeleteQuestion(id) {
  const { doc, deleteDoc } = window._fs;
  await deleteDoc(doc(db, "questions", id));
}
async function fbGetConfused(qId) {
  const { collection, getDocs } = window._fs;
  const snap = await getDocs(collection(db, "questions", qId, "confused"));
  return snap.docs.map(d => d.id);
}
async function fbToggleConfused(qId, username, isCurrentlyConfused) {
  const { doc, setDoc, deleteDoc } = window._fs;
  const ref = doc(db, "questions", qId, "confused", username);
  if (isCurrentlyConfused) await deleteDoc(ref);
  else await setDoc(ref, { at: Date.now() });
}
async function fbSaveProgress(username, progress) {
  const { doc, setDoc } = window._fs;
  await setDoc(doc(db, "progress", username), { data: progress, updatedAt: Date.now() });
}
async function fbGetProgress(username) {
  const { doc } = window._fs;
  const { getDoc } = await import("https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js");
  const snap = await getDoc(doc(db, "progress", username));
  return snap.exists() ? snap.data().data : {};
}
async function fbUploadImage(file, questionId) {
  const { ref, uploadBytes, getDownloadURL } = window._st;
  const r = ref(fbStorage, `question-images/${questionId}-${Date.now()}-${file.name}`);
  await uploadBytes(r, file);
  return getDownloadURL(r);
}

// ─── SMALL COMPONENTS ───────────────────────────────────────────────────────
function TagBadge({ tag, allTags, removable, onRemove, onClick, selected }) {
  const c = tagColor(tag, allTags);
  return (
    <span onClick={onClick} style={{
      display: "inline-flex", alignItems: "center", gap: 4,
      padding: "3px 10px", borderRadius: 20, fontSize: 12, fontWeight: 500,
      cursor: onClick ? "pointer" : "default",
      background: selected ? c.text : c.bg,
      color: selected ? c.bg : c.text,
      border: `1px solid ${c.border}`,
      transition: "all 0.15s", userSelect: "none",
    }}>
      {tag}
      {removable && <span onClick={e => { e.stopPropagation(); onRemove(); }} style={{ cursor: "pointer", opacity: 0.7 }}>×</span>}
    </span>
  );
}

function Btn({ onClick, children, variant = "ghost", disabled, style: s = {} }) {
  const styles = {
    primary: { bg: "var(--color-text-primary)", color: "var(--color-background-primary)", border: "var(--color-text-primary)" },
    ghost: { bg: "transparent", color: "var(--color-text-primary)", border: "var(--color-border-secondary)" },
    danger: { bg: "#FCEBEB", color: "#791F1F", border: "#F7C1C1" },
    success: { bg: "#EAF3DE", color: "#27500A", border: "#C0DD97" },
  }[variant];
  return (
    <button disabled={disabled} onClick={onClick} style={{
      padding: "9px 20px", fontSize: 14, fontWeight: variant === "primary" ? 500 : 400,
      borderRadius: "var(--border-radius-md)", cursor: disabled ? "default" : "pointer",
      border: `0.5px solid ${styles.border}`, background: styles.bg, color: styles.color,
      opacity: disabled ? 0.5 : 1, transition: "opacity 0.15s", ...s,
    }}
      onMouseOver={e => { if (!disabled) e.currentTarget.style.opacity = "0.8"; }}
      onMouseOut={e => { e.currentTarget.style.opacity = disabled ? "0.5" : "1"; }}>
      {children}
    </button>
  );
}

function Notification({ n }) {
  if (!n) return null;
  return (
    <div style={{
      position: "fixed", top: 20, right: 20, zIndex: 999,
      padding: "10px 18px", borderRadius: "var(--border-radius-md)", fontSize: 14, fontWeight: 500,
      background: n.type === "error" ? "#FCEBEB" : "#EAF3DE",
      color: n.type === "error" ? "#791F1F" : "#27500A",
      border: `0.5px solid ${n.type === "error" ? "#F7C1C1" : "#C0DD97"}`,
    }}>{n.msg}</div>
  );
}

// ─── MAIN APP ────────────────────────────────────────────────────────────────
export default function StudyApp() {
  const [authed, setAuthed]     = useState(() => localStorage.getItem("study_authed") === "1");
  const [username, setUsername] = useState(() => localStorage.getItem("study_username") || "");
  const [pwInput, setPwInput]   = useState("");
  const [nameInput, setNameInput] = useState("");
  const [pwError, setPwError]   = useState("");

  const [fbReady, setFbReady]   = useState(false);
  const [fbError, setFbError]   = useState(false);
  const [loading, setLoading]   = useState(true);

  const [questions, setQuestions]       = useState([]);
  const [userProgress, setUserProgress] = useState({});
  const [confusedMap, setConfusedMap]   = useState({});

  const [view, setView]                 = useState("home");
  const [selectedTags, setSelectedTags] = useState([]);
  const [queue, setQueue]               = useState([]);
  const [qIdx, setQIdx]                 = useState(0);
  const [revealed, setRevealed]         = useState(false);
  const [correct, setCorrect]           = useState(0);
  const [incorrect, setIncorrect]       = useState(0);
  const [sessionDone, setSessionDone]   = useState(false);

  const [newQ, setNewQ]           = useState({ question: "", answer: "", tags: [], imageUrl: null });
  const [tagInput, setTagInput]   = useState("");
  const [editId, setEditId]       = useState(null);
  const [imageFile, setImageFile] = useState(null);
  const [imgPreview, setImgPreview] = useState(null);
  const [uploading, setUploading] = useState(false);

  const [search, setSearch]       = useState("");
  const [filterTag, setFilterTag] = useState("");
  const [bankSort, setBankSort]   = useState("default");

  const [notif, setNotif] = useState(null);
  const fileRef = useRef();

  function notify(msg, type = "success") {
    setNotif({ msg, type });
    setTimeout(() => setNotif(null), 2500);
  }

  // ── Init Firebase once user is authed ─────────────────────────────────────
  useEffect(() => {
    if (!authed || !username) return;
    initFirebase().then(async ok => {
      if (!ok) { setFbError(true); setLoading(false); return; }
      setFbReady(true);
      try {
        let qs = await fbGetQuestions();
        if (qs.length === 0) {
          for (const q of SAMPLE_QUESTIONS) await fbAddQuestion(q);
          qs = await fbGetQuestions();
        }
        setQuestions(qs);
        const cm = {};
        await Promise.all(qs.map(async q => { cm[q.id] = await fbGetConfused(q.id); }));
        setConfusedMap(cm);
        const prog = await fbGetProgress(username);
        setUserProgress(prog);
      } catch (e) { console.error(e); setFbError(true); }
      setLoading(false);
    });
  }, [authed, username]);

  // ── Auth screens ──────────────────────────────────────────────────────────
  function handlePassword() {
    if (pwInput === APP_PASSWORD) {
      localStorage.setItem("study_authed", "1");
      setAuthed(true); setPwError("");
    } else { setPwError("Incorrect password, try again."); }
  }

  function handleName() {
    const n = nameInput.trim();
    if (!n) return;
    localStorage.setItem("study_username", n);
    setUsername(n);
  }

  if (!authed) return (
    <div style={{ maxWidth: 380, margin: "4rem auto", padding: "0 1rem" }}>
      <h2 style={{ fontSize: 20, fontWeight: 500, margin: "0 0 6px", color: "var(--color-text-primary)" }}>Study app</h2>
      <p style={{ fontSize: 14, color: "var(--color-text-secondary)", margin: "0 0 1.5rem" }}>Enter the group password to continue.</p>
      <input type="password" value={pwInput} onChange={e => setPwInput(e.target.value)}
        onKeyDown={e => e.key === "Enter" && handlePassword()} placeholder="Password…"
        style={{ width: "100%", padding: "10px 12px", fontSize: 14, borderRadius: "var(--border-radius-md)", border: `0.5px solid ${pwError ? "#F7C1C1" : "var(--color-border-secondary)"}`, background: "var(--color-background-primary)", color: "var(--color-text-primary)", boxSizing: "border-box", marginBottom: 8 }} />
      {pwError && <p style={{ fontSize: 13, color: "#791F1F", margin: "0 0 10px" }}>{pwError}</p>}
      <Btn variant="primary" onClick={handlePassword} style={{ width: "100%" }}>Continue</Btn>
    </div>
  );

  if (!username) return (
    <div style={{ maxWidth: 380, margin: "4rem auto", padding: "0 1rem" }}>
      <h2 style={{ fontSize: 20, fontWeight: 500, margin: "0 0 6px", color: "var(--color-text-primary)" }}>What should we call you?</h2>
      <p style={{ fontSize: 14, color: "var(--color-text-secondary)", margin: "0 0 1.5rem" }}>Just your display name — no account needed.</p>
      <input value={nameInput} onChange={e => setNameInput(e.target.value)}
        onKeyDown={e => e.key === "Enter" && handleName()} placeholder="Your name…"
        style={{ width: "100%", padding: "10px 12px", fontSize: 14, borderRadius: "var(--border-radius-md)", border: "0.5px solid var(--color-border-secondary)", background: "var(--color-background-primary)", color: "var(--color-text-primary)", boxSizing: "border-box", marginBottom: 12 }} />
      <Btn variant="primary" onClick={handleName} style={{ width: "100%" }}>Let's go</Btn>
    </div>
  );

  if (loading) return <div style={{ textAlign: "center", padding: "4rem", color: "var(--color-text-secondary)", fontSize: 14 }}>Loading question bank…</div>;

  if (fbError) return (
    <div style={{ maxWidth: 560, margin: "3rem auto", padding: "0 1rem" }}>
      <div style={{ background: "#FCEBEB", border: "0.5px solid #F7C1C1", borderRadius: "var(--border-radius-lg)", padding: "1.25rem 1.5rem" }}>
        <p style={{ fontSize: 15, fontWeight: 500, color: "#791F1F", margin: "0 0 8px" }}>Firebase not configured yet</p>
        <p style={{ fontSize: 13, color: "#791F1F", margin: 0, lineHeight: 1.7 }}>
          Update the <code>FIREBASE_CONFIG</code> at the top of the file with your project credentials, then redeploy. See the setup guide (below) for step-by-step instructions.
        </p>
      </div>
    </div>
  );

  // ── Derived state ─────────────────────────────────────────────────────────
  const allTags = getAllTags(questions);
  const isConfused = id => (confusedMap[id] || []).includes(username);
  const confusedCount = id => (confusedMap[id] || []).length;

  const filteredQuestions = questions
    .filter(q => {
      const ms = !search || q.question.toLowerCase().includes(search.toLowerCase());
      const mt = !filterTag || (q.tags || []).includes(filterTag);
      return ms && mt;
    })
    .sort((a, b) => bankSort === "confused" ? confusedCount(b.id) - confusedCount(a.id) : 0);

  const current = queue[qIdx];
  const total = queue.length;
  const progressPct = total > 0 ? (qIdx / total) * 100 : 0;
  const currentScore = current ? (userProgress[current.id] ?? 0) : 0;

  // ── Actions ───────────────────────────────────────────────────────────────
  function startStudy() {
    const q = buildStudyQueue(questions, userProgress, selectedTags);
    if (!q.length) { notify("No questions match selected topics.", "error"); return; }
    setQueue(q); setQIdx(0); setRevealed(false);
    setCorrect(0); setIncorrect(0); setSessionDone(false);
    setView("study");
  }

  async function nextQuestion(wasCorrect) {
    const prev = userProgress[current.id] ?? 0;
    const next = Math.max(0, wasCorrect ? prev + 1 : prev - 2);
    const updated = { ...userProgress, [current.id]: next };
    setUserProgress(updated);
    fbSaveProgress(username, updated);
    if (wasCorrect) setCorrect(c => c + 1); else setIncorrect(c => c + 1);
    if (qIdx + 1 >= total) { setSessionDone(true); return; }
    setQIdx(i => i + 1);
    setRevealed(false);
  }

  async function toggleConfused(id) {
    const cur = isConfused(id);
    await fbToggleConfused(id, username, cur);
    setConfusedMap(cm => ({ ...cm, [id]: cur ? (cm[id] || []).filter(u => u !== username) : [...(cm[id] || []), username] }));
  }

  function addTag(tag) {
    const t = tag.trim();
    if (!t || newQ.tags.includes(t)) return;
    setNewQ(q => ({ ...q, tags: [...q.tags, t] }));
    setTagInput("");
  }

  function handleImageChange(e) {
    const file = e.target.files[0];
    if (!file) return;
    setImageFile(file);
    setImgPreview(URL.createObjectURL(file));
  }

  async function saveQuestion() {
    if (!newQ.question.trim() || !newQ.answer.trim()) { notify("Question and answer are required.", "error"); return; }
    setUploading(true);
    try {
      let imageUrl = newQ.imageUrl || null;
      if (imageFile) imageUrl = await fbUploadImage(imageFile, editId || `new-${Date.now()}`);
      const payload = { question: newQ.question.trim(), answer: newQ.answer.trim(), tags: newQ.tags, imageUrl, author: username };
      if (editId) {
        await fbUpdateQuestion(editId, payload);
        setQuestions(qs => qs.map(q => q.id === editId ? { ...q, ...payload } : q));
        notify("Question updated!");
      } else {
        const id = await fbAddQuestion(payload);
        setQuestions(qs => [...qs, { id, ...payload }]);
        setConfusedMap(cm => ({ ...cm, [id]: [] }));
        notify("Question added!");
      }
      resetForm(); setView("manage");
    } catch (e) { notify("Save failed — check Firebase config.", "error"); }
    setUploading(false);
  }

  function resetForm() {
    setNewQ({ question: "", answer: "", tags: [], imageUrl: null });
    setImageFile(null); setImgPreview(null); setTagInput(""); setEditId(null);
  }

  async function deleteQuestion(id) {
    await fbDeleteQuestion(id);
    setQuestions(qs => qs.filter(q => q.id !== id));
    notify("Question deleted.");
  }

  function startEdit(q) {
    setNewQ({ question: q.question, answer: q.answer, tags: [...(q.tags || [])], imageUrl: q.imageUrl || null });
    setImgPreview(q.imageUrl || null); setImageFile(null); setEditId(q.id); setView("add");
  }

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <div style={{ fontFamily: "var(--font-sans)", maxWidth: 760, margin: "0 auto", padding: "0 0 3rem" }}>
      <h2 className="sr-only">Study Quiz App</h2>
      <Notification n={notif} />

      {/* Nav */}
      <nav style={{ display: "flex", gap: 8, padding: "1.25rem 0 1.5rem", borderBottom: "0.5px solid var(--color-border-tertiary)", marginBottom: "1.75rem", flexWrap: "wrap", alignItems: "center" }}>
        {[
          { key: "home", label: "Study" },
          { key: "manage", label: `Question Bank (${questions.length})` },
          { key: "add", label: editId ? "Edit Question" : "Add Question" },
        ].map(({ key, label }) => (
          <button key={key} onClick={() => {
            if (key === "add" && editId) resetForm();
            setView(key);
          }} style={{
            padding: "7px 18px", borderRadius: "var(--border-radius-md)", fontSize: 14, cursor: "pointer",
            border: "0.5px solid", transition: "all 0.15s",
            borderColor: view === key ? "var(--color-border-primary)" : "var(--color-border-tertiary)",
            background: view === key ? "var(--color-background-secondary)" : "transparent",
            color: view === key ? "var(--color-text-primary)" : "var(--color-text-secondary)",
            fontWeight: view === key ? 500 : 400,
          }}>{label}</button>
        ))}
        <span style={{ marginLeft: "auto", fontSize: 13, color: "var(--color-text-secondary)" }}>
          Studying as <strong style={{ fontWeight: 500, color: "var(--color-text-primary)" }}>{username}</strong>
          <span onClick={() => { localStorage.removeItem("study_username"); setUsername(""); }}
            style={{ marginLeft: 8, cursor: "pointer", textDecoration: "underline", color: "var(--color-text-secondary)" }}>change</span>
        </span>
      </nav>

      {/* ── HOME ── */}
      {view === "home" && (
        <div>
          <h2 style={{ fontSize: 20, fontWeight: 500, margin: "0 0 6px", color: "var(--color-text-primary)" }}>Choose topics to study</h2>
          <p style={{ fontSize: 14, color: "var(--color-text-secondary)", margin: "0 0 1.25rem" }}>
            Questions you've struggled with will appear first. Leave unselected to study everything.
          </p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: "1.5rem" }}>
            {allTags.map(tag => (
              <TagBadge key={tag} tag={tag} allTags={allTags} selected={selectedTags.includes(tag)} onClick={() => setSelectedTags(ts => ts.includes(tag) ? ts.filter(t => t !== tag) : [...ts, tag])} />
            ))}
          </div>
          {selectedTags.length > 0 && (
            <p style={{ fontSize: 13, color: "var(--color-text-secondary)", marginBottom: "1.5rem" }}>
              {buildStudyQueue(questions, userProgress, selectedTags).length} questions in queue.{" "}
              <span onClick={() => setSelectedTags([])} style={{ cursor: "pointer", color: "#185FA5", textDecoration: "underline" }}>Clear</span>
            </p>
          )}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 12, marginBottom: "2rem" }}>
            {[
              { label: "Total questions", value: questions.length },
              { label: "Topics", value: allTags.length },
              { label: "Your mastered", value: Object.values(userProgress).filter(v => v >= 3).length },
              { label: "Group confused", value: Object.values(confusedMap).filter(v => v.length > 0).length },
            ].map(({ label, value }) => (
              <div key={label} style={{ background: "var(--color-background-secondary)", borderRadius: "var(--border-radius-md)", padding: "1rem" }}>
                <p style={{ fontSize: 13, color: "var(--color-text-secondary)", margin: "0 0 4px" }}>{label}</p>
                <p style={{ fontSize: 22, fontWeight: 500, margin: 0, color: "var(--color-text-primary)" }}>{value}</p>
              </div>
            ))}
          </div>
          <Btn variant="primary" onClick={startStudy}>Start session →</Btn>
        </div>
      )}

      {/* ── STUDY SESSION ── */}
      {view === "study" && !sessionDone && current && (
        <div>
          {/* Progress */}
          <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: "1.5rem" }}>
            <div style={{ flex: 1, height: 4, background: "var(--color-background-secondary)", borderRadius: 2 }}>
              <div style={{ width: `${progressPct}%`, height: "100%", background: "var(--color-text-primary)", borderRadius: 2, transition: "width 0.3s" }} />
            </div>
            <span style={{ fontSize: 13, color: "var(--color-text-secondary)", whiteSpace: "nowrap" }}>{qIdx}/{total}</span>
          </div>
          {/* Score tally */}
          <div style={{ display: "flex", gap: 8, marginBottom: "1.5rem", flexWrap: "wrap", alignItems: "center" }}>
            <span style={{ fontSize: 13, padding: "4px 12px", borderRadius: 20, background: "#EAF3DE", color: "#27500A", border: "1px solid #C0DD97" }}>✓ {correct}</span>
            <span style={{ fontSize: 13, padding: "4px 12px", borderRadius: 20, background: "#FCEBEB", color: "#791F1F", border: "1px solid #F7C1C1" }}>✗ {incorrect}</span>
            {currentScore <= -2 && <span style={{ fontSize: 12, padding: "4px 12px", borderRadius: 20, background: "#FAEEDA", color: "#633806", border: "1px solid #FAC775" }}>⚡ Priority question</span>}
            {confusedCount(current.id) > 0 && <span style={{ fontSize: 12, padding: "4px 12px", borderRadius: 20, background: "#FAEEDA", color: "#633806", border: "1px solid #FAC775" }}>🤔 {confusedCount(current.id)} others confused</span>}
          </div>
          {/* Card */}
          <div style={{ background: "var(--color-background-primary)", border: "0.5px solid var(--color-border-tertiary)", borderRadius: "var(--border-radius-lg)", padding: "1.75rem", marginBottom: "1.25rem" }}>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: "1rem", alignItems: "center" }}>
              {(current.tags || []).map(t => <TagBadge key={t} tag={t} allTags={allTags} />)}
              {current.author && <span style={{ fontSize: 12, color: "var(--color-text-secondary)", marginLeft: "auto" }}>by {current.author}</span>}
            </div>
            <p style={{ fontSize: 18, fontWeight: 500, margin: "0 0 1.5rem", color: "var(--color-text-primary)", lineHeight: 1.5 }}>{current.question}</p>

            {!revealed ? (
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
                <Btn onClick={() => setRevealed(true)}>Reveal answer</Btn>
                <button onClick={() => toggleConfused(current.id)} style={{
                  padding: "9px 16px", fontSize: 13, borderRadius: "var(--border-radius-md)", cursor: "pointer",
                  border: `0.5px solid ${isConfused(current.id) ? "#FAC775" : "var(--color-border-tertiary)"}`,
                  background: isConfused(current.id) ? "#FAEEDA" : "transparent",
                  color: isConfused(current.id) ? "#633806" : "var(--color-text-secondary)",
                }}>
                  🤔 {isConfused(current.id) ? "Confused" : "Mark confused"}{confusedCount(current.id) > 0 ? ` · ${confusedCount(current.id)}` : ""}
                </button>
              </div>
            ) : (
              <div>
                <div style={{ background: "var(--color-background-secondary)", borderRadius: "var(--border-radius-md)", padding: "1rem 1.25rem", marginBottom: "1rem", borderLeft: "3px solid var(--color-border-secondary)" }}>
                  <p style={{ fontSize: 13, color: "var(--color-text-secondary)", margin: "0 0 6px", fontWeight: 500 }}>Answer</p>
                  <p style={{ fontSize: 15, margin: 0, color: "var(--color-text-primary)", lineHeight: 1.6 }}>{current.answer}</p>
                  {current.imageUrl && (
                    <img src={current.imageUrl} alt="Answer illustration" style={{ marginTop: 12, maxWidth: "100%", maxHeight: 320, borderRadius: "var(--border-radius-md)", objectFit: "contain" }} />
                  )}
                </div>
                <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                  <Btn variant="success" onClick={() => nextQuestion(true)}>✓ Got it</Btn>
                  <Btn variant="danger" onClick={() => nextQuestion(false)}>✗ Still learning</Btn>
                  <button onClick={() => toggleConfused(current.id)} style={{
                    padding: "9px 16px", fontSize: 13, borderRadius: "var(--border-radius-md)", cursor: "pointer",
                    border: `0.5px solid ${isConfused(current.id) ? "#FAC775" : "var(--color-border-tertiary)"}`,
                    background: isConfused(current.id) ? "#FAEEDA" : "transparent",
                    color: isConfused(current.id) ? "#633806" : "var(--color-text-secondary)",
                  }}>
                    🤔 {isConfused(current.id) ? "Confused" : "Mark confused"}{confusedCount(current.id) > 0 ? ` · ${confusedCount(current.id)}` : ""}
                  </button>
                </div>
              </div>
            )}
          </div>
          <button onClick={() => setView("home")} style={{ fontSize: 13, color: "var(--color-text-secondary)", background: "none", border: "none", cursor: "pointer", padding: 0 }}>← End session</button>
        </div>
      )}

      {/* ── SESSION DONE ── */}
      {view === "study" && sessionDone && (
        <div style={{ textAlign: "center", padding: "3rem 0" }}>
          <p style={{ fontSize: 48, margin: "0 0 1rem" }}>{correct / total >= 0.8 ? "🎉" : correct / total >= 0.5 ? "📚" : "💪"}</p>
          <h2 style={{ fontSize: 22, fontWeight: 500, margin: "0 0 6px", color: "var(--color-text-primary)" }}>Session complete</h2>
          <p style={{ fontSize: 15, color: "var(--color-text-secondary)", marginBottom: "2rem" }}>
            {correct} of {total} correct ({Math.round((correct / total) * 100)}%)
          </p>
          <div style={{ display: "flex", gap: 12, justifyContent: "center" }}>
            <Btn variant="primary" onClick={startStudy}>Study again</Btn>
            <Btn onClick={() => setView("home")}>Change topics</Btn>
          </div>
        </div>
      )}

      {/* ── QUESTION BANK ── */}
      {view === "manage" && (
        <div>
          <div style={{ display: "flex", gap: 10, marginBottom: "1.25rem", flexWrap: "wrap" }}>
            <input placeholder="Search questions…" value={search} onChange={e => setSearch(e.target.value)}
              style={{ flex: "1 1 200px", padding: "8px 12px", fontSize: 14, borderRadius: "var(--border-radius-md)", border: "0.5px solid var(--color-border-secondary)", background: "var(--color-background-primary)", color: "var(--color-text-primary)" }} />
            <select value={filterTag} onChange={e => setFilterTag(e.target.value)}
              style={{ padding: "8px 12px", fontSize: 14, borderRadius: "var(--border-radius-md)", border: "0.5px solid var(--color-border-secondary)", background: "var(--color-background-primary)", color: "var(--color-text-primary)", cursor: "pointer" }}>
              <option value="">All topics</option>
              {allTags.map(t => <option key={t} value={t}>{t}</option>)}
            </select>
            <select value={bankSort} onChange={e => setBankSort(e.target.value)}
              style={{ padding: "8px 12px", fontSize: 14, borderRadius: "var(--border-radius-md)", border: "0.5px solid var(--color-border-secondary)", background: "var(--color-background-primary)", color: "var(--color-text-primary)", cursor: "pointer" }}>
              <option value="default">Default order</option>
              <option value="confused">Most confused first</option>
            </select>
          </div>
          <p style={{ fontSize: 13, color: "var(--color-text-secondary)", marginBottom: "1rem" }}>{filteredQuestions.length} questions</p>
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {filteredQuestions.map(q => (
              <div key={q.id} style={{ background: "var(--color-background-primary)", border: "0.5px solid var(--color-border-tertiary)", borderRadius: "var(--border-radius-lg)", padding: "1rem 1.25rem", display: "flex", alignItems: "flex-start", gap: 12 }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <p style={{ fontSize: 14, fontWeight: 500, margin: "0 0 4px", color: "var(--color-text-primary)", lineHeight: 1.4 }}>{q.question}</p>
                  <p style={{ fontSize: 13, color: "var(--color-text-secondary)", margin: "0 0 8px", lineHeight: 1.4 }}>{q.answer}</p>
                  {q.imageUrl && <img src={q.imageUrl} alt="" style={{ maxHeight: 80, borderRadius: 6, marginBottom: 8, objectFit: "contain", display: "block" }} />}
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 5, alignItems: "center" }}>
                    {(q.tags || []).map(t => <TagBadge key={t} tag={t} allTags={allTags} />)}
                    {confusedCount(q.id) > 0 && (
                      <span style={{ fontSize: 12, padding: "2px 10px", borderRadius: 20, background: "#FAEEDA", color: "#633806", border: "1px solid #FAC775" }}>
                        🤔 {confusedCount(q.id)} confused
                      </span>
                    )}
                    {q.author && <span style={{ fontSize: 11, color: "var(--color-text-secondary)" }}>by {q.author}</span>}
                  </div>
                </div>
                <div style={{ display: "flex", gap: 6, flexShrink: 0 }}>
                  <button onClick={() => startEdit(q)} style={{ padding: "5px 12px", fontSize: 12, borderRadius: "var(--border-radius-md)", border: "0.5px solid var(--color-border-secondary)", background: "transparent", cursor: "pointer", color: "var(--color-text-secondary)" }}>Edit</button>
                  <button onClick={() => deleteQuestion(q.id)} style={{ padding: "5px 12px", fontSize: 12, borderRadius: "var(--border-radius-md)", border: "0.5px solid #F7C1C1", background: "#FCEBEB", cursor: "pointer", color: "#791F1F" }}>Delete</button>
                </div>
              </div>
            ))}
            {!filteredQuestions.length && <p style={{ fontSize: 14, color: "var(--color-text-secondary)", textAlign: "center", padding: "2rem 0" }}>No questions found.</p>}
          </div>
        </div>
      )}

      {/* ── ADD / EDIT ── */}
      {view === "add" && (
        <div style={{ maxWidth: 560 }}>
          <h2 style={{ fontSize: 18, fontWeight: 500, margin: "0 0 1.5rem", color: "var(--color-text-primary)" }}>
            {editId ? "Edit question" : "Add a new question"}
          </h2>

          <div style={{ marginBottom: "1.25rem" }}>
            <label style={{ display: "block", fontSize: 13, fontWeight: 500, color: "var(--color-text-secondary)", marginBottom: 6 }}>Question</label>
            <textarea value={newQ.question} onChange={e => setNewQ(q => ({ ...q, question: e.target.value }))} rows={3} placeholder="Enter your question…"
              style={{ width: "100%", padding: "10px 12px", fontSize: 14, borderRadius: "var(--border-radius-md)", border: "0.5px solid var(--color-border-secondary)", background: "var(--color-background-primary)", color: "var(--color-text-primary)", resize: "vertical", boxSizing: "border-box", lineHeight: 1.5 }} />
          </div>

          <div style={{ marginBottom: "1.25rem" }}>
            <label style={{ display: "block", fontSize: 13, fontWeight: 500, color: "var(--color-text-secondary)", marginBottom: 6 }}>Answer</label>
            <textarea value={newQ.answer} onChange={e => setNewQ(q => ({ ...q, answer: e.target.value }))} rows={3} placeholder="Enter the answer…"
              style={{ width: "100%", padding: "10px 12px", fontSize: 14, borderRadius: "var(--border-radius-md)", border: "0.5px solid var(--color-border-secondary)", background: "var(--color-background-primary)", color: "var(--color-text-primary)", resize: "vertical", boxSizing: "border-box", lineHeight: 1.5 }} />
          </div>

          {/* Image */}
          <div style={{ marginBottom: "1.25rem" }}>
            <label style={{ display: "block", fontSize: 13, fontWeight: 500, color: "var(--color-text-secondary)", marginBottom: 6 }}>Answer image (optional)</label>
            {imgPreview && (
              <div style={{ marginBottom: 10, position: "relative", display: "inline-block" }}>
                <img src={imgPreview} alt="Preview" style={{ maxHeight: 180, maxWidth: "100%", borderRadius: "var(--border-radius-md)", objectFit: "contain", border: "0.5px solid var(--color-border-tertiary)" }} />
                <button onClick={() => { setImageFile(null); setImgPreview(null); setNewQ(q => ({ ...q, imageUrl: null })); }}
                  style={{ position: "absolute", top: 6, right: 6, width: 24, height: 24, borderRadius: "50%", border: "0.5px solid #F7C1C1", background: "#FCEBEB", color: "#791F1F", cursor: "pointer", fontSize: 14, display: "flex", alignItems: "center", justifyContent: "center" }}>×</button>
              </div>
            )}
            <input ref={fileRef} type="file" accept="image/*" onChange={handleImageChange} style={{ display: "none" }} />
            <button onClick={() => fileRef.current.click()} style={{ padding: "8px 16px", fontSize: 13, borderRadius: "var(--border-radius-md)", border: "0.5px solid var(--color-border-secondary)", background: "transparent", cursor: "pointer", color: "var(--color-text-secondary)" }}>
              {imgPreview ? "Change image" : "Upload image"}
            </button>
          </div>

          {/* Topics */}
          <div style={{ marginBottom: "1.5rem" }}>
            <label style={{ display: "block", fontSize: 13, fontWeight: 500, color: "var(--color-text-secondary)", marginBottom: 6 }}>Topics</label>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 8 }}>
              {newQ.tags.map(t => <TagBadge key={t} tag={t} allTags={allTags} removable onRemove={() => setNewQ(q => ({ ...q, tags: q.tags.filter(x => x !== t) }))} />)}
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              <input value={tagInput} onChange={e => setTagInput(e.target.value)}
                onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); addTag(tagInput); } }}
                placeholder="Type topic and press Enter…" list="tag-suggestions"
                style={{ flex: 1, padding: "8px 12px", fontSize: 14, borderRadius: "var(--border-radius-md)", border: "0.5px solid var(--color-border-secondary)", background: "var(--color-background-primary)", color: "var(--color-text-primary)" }} />
              <datalist id="tag-suggestions">{allTags.filter(t => !newQ.tags.includes(t)).map(t => <option key={t} value={t} />)}</datalist>
              <Btn onClick={() => addTag(tagInput)}>Add</Btn>
            </div>
            {allTags.filter(t => !newQ.tags.includes(t)).length > 0 && (
              <div style={{ marginTop: 10 }}>
                <p style={{ fontSize: 12, color: "var(--color-text-secondary)", margin: "0 0 6px" }}>Existing topics — click to add:</p>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
                  {allTags.filter(t => !newQ.tags.includes(t)).map(t => (
                    <span key={t} onClick={() => setNewQ(q => ({ ...q, tags: [...q.tags, t] }))}
                      style={{ fontSize: 12, padding: "2px 10px", borderRadius: 20, border: "0.5px solid var(--color-border-tertiary)", cursor: "pointer", color: "var(--color-text-secondary)", background: "var(--color-background-secondary)" }}>
                      {t}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div style={{ display: "flex", gap: 10 }}>
            <Btn variant="primary" onClick={saveQuestion} disabled={uploading}>{uploading ? "Saving…" : editId ? "Save changes" : "Add question"}</Btn>
            <Btn onClick={() => { resetForm(); setView("manage"); }}>Cancel</Btn>
          </div>
        </div>
      )}
    </div>
  );
}
