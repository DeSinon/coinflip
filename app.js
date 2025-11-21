// app.js (ES module)

// 1) Firebase imports
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import {
  getFirestore, doc, getDoc, setDoc, runTransaction,
  collection, onSnapshot, query, orderBy
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

// 2) Your Firebase config
// Import the functions you need from the SDKs you need
import { initializeApp } from "firebase/app";
import { getAnalytics } from "firebase/analytics";
// TODO: Add SDKs for Firebase products that you want to use
// https://firebase.google.com/docs/web/setup#available-libraries

// Your web app's Firebase configuration
// For Firebase JS SDK v7.20.0 and later, measurementId is optional
const firebaseConfig = {
  apiKey: "AIzaSyCmOEvkTvRVUBF-2xjYk14hdD5CB0w2-LY",
  authDomain: "coinflip-f40c8.firebaseapp.com",
  projectId: "coinflip-f40c8",
  storageBucket: "coinflip-f40c8.firebasestorage.app",
  messagingSenderId: "400358395786",
  appId: "1:400358395786:web:2038e67e15a6f8f20ec273",
  measurementId: "G-R922BJ78NQ"
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);
const analytics = getAnalytics(app);
const app = initializeApp(firebaseConfig);
const db = getFirestore(app);

// ---- DOM ----
const nameInput = document.getElementById("nameInput");
const joinBtn = document.getElementById("joinBtn");
const changeBtn = document.getElementById("changeBtn");
const flipBtn = document.getElementById("flipBtn");
const coinEl = document.getElementById("coin");

const currentPlayerEl = document.getElementById("currentPlayer");
const yourFlipsEl = document.getElementById("yourFlips");
const headsStreakNowEl = document.getElementById("headsStreakNow");
const tailsStreakNowEl = document.getElementById("tailsStreakNow");
const bestHeadsEl = document.getElementById("bestHeads");
const bestTailsEl = document.getElementById("bestTails");
const siteTotalEl = document.getElementById("siteTotal");
const resultEl = document.getElementById("result");
const historyEl = document.getElementById("history");
const boardListEl = document.getElementById("boardList");
const playerCountEl = document.getElementById("playerCount");
const sortFlipsBtn = document.getElementById("sortFlips");
const sortBestBtn = document.getElementById("sortBest");

let currentPlayerId = null;
let currentPlayerName = null;
let sortMode = "flips"; // "flips" or "best"

// local recent history (per device, just for UI)
let recentHistory = [];

// ---- Helpers ----
const slugify = (name) =>
  name.trim().toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 18);

function setResult(text, good) {
  resultEl.textContent = text;
  resultEl.className = "result " + (good ? "good" : "bad");
}

function renderHistory() {
  historyEl.innerHTML = recentHistory.length
    ? recentHistory.map(h => `
        <div class="histItem">
          <div><strong>${h.name}</strong></div>
          <div>${h.outcome}</div>
        </div>
      `).join("")
    : `<div class="boardMeta" style="padding:8px;">No flips yet</div>`;
}

// ---- Join / Change player ----
async function joinPlayer() {
  const raw = nameInput.value;
  const clean = raw.trim();
  if (!clean) return;

  const id = slugify(clean);
  if (!id) return alert("Name needs at least one letter/number.");

  currentPlayerId = id;
  currentPlayerName = clean;

  currentPlayerEl.textContent = clean;
  changeBtn.disabled = false;
  flipBtn.disabled = false;

  // create doc if new
  const ref = doc(db, "players", id);
  const snap = await getDoc(ref);
  if (!snap.exists()) {
    await setDoc(ref, {
      name: clean,
      flips: 0,
      heads: 0,
      tails: 0,
      headsStreak: 0,
      tailsStreak: 0,
      bestHeadsStreak: 0,
      bestTailsStreak: 0,
      updatedAt: Date.now()
    });
  }
}

function changePlayer() {
  currentPlayerId = null;
  currentPlayerName = null;
  currentPlayerEl.textContent = "—";
  flipBtn.disabled = true;
  changeBtn.disabled = true;

  yourFlipsEl.textContent = "0";
  headsStreakNowEl.textContent = "0";
  tailsStreakNowEl.textContent = "0";
  bestHeadsEl.textContent = "0";
  bestTailsEl.textContent = "0";

  setResult("", true);
  nameInput.focus();
}

// ---- Flip with correct streak logic + atomic update ----
async function flip() {
  if (!currentPlayerId) return;

  flipBtn.disabled = true;
  resultEl.textContent = "";

  const isHeads = Math.random() < 0.5;
  const outcome = isHeads ? "Heads" : "Tails";

  // coin animation
  const spins = 6 + Math.floor(Math.random() * 4);
  const angle = (isHeads ? 0 : 180) + spins * 360;
  coinEl.style.transform = `rotateY(${angle}deg)`;

  try {
    const playerRef = doc(db, "players", currentPlayerId);

    await runTransaction(db, async (tx) => {
      const snap = await tx.get(playerRef);
      const p = snap.exists() ? snap.data() : null;

      const flips = (p?.flips ?? 0) + 1;
      const heads = (p?.heads ?? 0) + (isHeads ? 1 : 0);
      const tails = (p?.tails ?? 0) + (!isHeads ? 1 : 0);

      // current streaks
      let headsStreak = p?.headsStreak ?? 0;
      let tailsStreak = p?.tailsStreak ?? 0;

      if (isHeads) {
        headsStreak = headsStreak + 1;
        tailsStreak = 0;
      } else {
        tailsStreak = tailsStreak + 1;
        headsStreak = 0;
      }

      const bestHeadsStreak = Math.max(p?.bestHeadsStreak ?? 0, headsStreak);
      const bestTailsStreak = Math.max(p?.bestTailsStreak ?? 0, tailsStreak);

      tx.set(playerRef, {
        name: currentPlayerName,
        flips, heads, tails,
        headsStreak, tailsStreak,
        bestHeadsStreak, bestTailsStreak,
        updatedAt: Date.now()
      }, { merge: true });
    });

    // local history
    recentHistory.unshift({ name: currentPlayerName, outcome });
    recentHistory = recentHistory.slice(0, 25);
    renderHistory();

    setResult(outcome.toUpperCase() + "!", isHeads);
  } catch (e) {
    console.error(e);
    alert("Flip failed. Check Firebase config / rules.");
  } finally {
    flipBtn.disabled = false;
  }
}

// ---- Live leaderboard ----
function listenLeaderboard() {
  // always listen ordered by flips; we re-sort client-side if needed
  const qy = query(collection(db, "players"), orderBy("flips", "desc"));
  onSnapshot(qy, (snap) => {
    const players = [];
    let siteTotal = 0;

    snap.forEach(docu => {
      const d = docu.data();
      players.push({ id: docu.id, ...d });
      siteTotal += d.flips || 0;
    });

    siteTotalEl.textContent = siteTotal;
    playerCountEl.textContent = `${players.length} players`;

    // sort mode
    players.sort((a,b) => {
      if (sortMode === "best") {
        const aBest = Math.max(a.bestHeadsStreak||0, a.bestTailsStreak||0);
        const bBest = Math.max(b.bestHeadsStreak||0, b.bestTailsStreak||0);
        return bBest - aBest || (b.flips||0) - (a.flips||0);
      }
      return (b.flips||0) - (a.flips||0);
    });

    boardListEl.innerHTML = players.length
      ? players.map((p, i) => {
          const rankCls = i===0?"r1":i===1?"r2":i===2?"r3":"";
          const best = Math.max(p.bestHeadsStreak||0, p.bestTailsStreak||0);

          return `
            <div class="boardRow">
              <div class="rank ${rankCls}">${i+1}</div>
              <div>
                <div class="boardName">${p.name}</div>
                <div class="boardMeta">
                  flips ${p.flips||0} • H ${p.heads||0} / T ${p.tails||0}
                  • best streak ${best}
                </div>
              </div>
              <div class="boardScore">${sortMode==="best" ? best : (p.flips||0)}</div>
            </div>
          `;
        }).join("")
      : `<div class="boardMeta" style="padding:8px;">No one yet. You first.</div>`;

    // if current player is visible, update their stats panel live
    if (currentPlayerId) {
      const me = players.find(p => p.id === currentPlayerId);
      if (me) {
        yourFlipsEl.textContent = me.flips || 0;
        headsStreakNowEl.textContent = me.headsStreak || 0;
        tailsStreakNowEl.textContent = me.tailsStreak || 0;
        bestHeadsEl.textContent = me.bestHeadsStreak || 0;
        bestTailsEl.textContent = me.bestTailsStreak || 0;
      }
    }
  });
}

// ---- Sorting toggles ----
sortFlipsBtn.addEventListener("click", () => {
  sortMode = "flips";
  sortFlipsBtn.classList.add("active");
  sortBestBtn.classList.remove("active");
});
sortBestBtn.addEventListener("click", () => {
  sortMode = "best";
  sortBestBtn.classList.add("active");
  sortFlipsBtn.classList.remove("active");
});

// ---- Events ----
joinBtn.addEventListener("click", joinPlayer);
nameInput.addEventListener("keydown", (e)=> {
  if (e.key === "Enter") joinPlayer();
});
changeBtn.addEventListener("click", changePlayer);
flipBtn.addEventListener("click", flip);

// start listening
listenLeaderboard();
renderHistory();
