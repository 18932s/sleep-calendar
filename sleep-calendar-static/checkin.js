"use strict";

const namespace = "riri.checkin.v1.";
const appName = "涵涵宵宵的早睡日历";
const defaultTopic = { id: "daily", name: "每日早睡签到" };
const journeyStart = "2026-12-14";
const milestoneName = "小宋的礼物🎁";
const milestones = [7, 31].map((day) => ({ day, date: dayAtOffset(journeyStart, day - 1) }));
const firstCalendarMonth = "1900-01";
const lastCalendarMonth = "9999-12";
const weekdayNames = ["日", "一", "二", "三", "四", "五", "六"];
const beijingDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Shanghai",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const byId = (id) => document.getElementById(id);
const topicDialog = byId("topic-dialog");
const shareDialog = byId("share-dialog");
const praisePanel = byId("praise-panel");
const praiseControl = byId("praise-control");
const praiseLines = Array.from(byId("praise-lines").children);
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

let topics = [defaultTopic];
let activeTopic = defaultTopic;
let selectedMonth;
let displayedToday;
let records = new Set();
let storageUsable = true;
let praisePaused = reducedMotion.matches;
let praiseTimer;
let praiseIndex = 0;

function todayKey() {
  const parts = Object.fromEntries(beijingDate.formatToParts(new Date()).map(({ type, value }) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function dateAt(key) {
  return new Date(`${key}T12:00:00Z`);
}

function dayAtOffset(key, days) {
  const date = dateAt(key);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function monthAtOffset(month, offset) {
  const date = dateAt(`${month}-01`);
  date.setUTCMonth(date.getUTCMonth() + offset);
  return date.toISOString().slice(0, 7);
}

function normalizedName(value) {
  return Array.from(value.trim().replace(/\s+/g, " ")).slice(0, 24).join("");
}

function recordPrefix() {
  return `${namespace}record.${activeTopic.id}.`;
}

function loadStorage() {
  try {
    const keys = Object.keys(localStorage);
    topics = [defaultTopic];
    for (const key of keys.filter((key) => key.startsWith(`${namespace}topic.`))) {
      const id = key.slice(`${namespace}topic.`.length);
      const name = normalizedName(localStorage.getItem(key) || "");
      if (/^[a-z0-9-]{1,48}$/.test(id) && id !== defaultTopic.id && name) {
        topics.push({ id, name });
      }
    }
    topics.sort((a, b) => Number(b.id === defaultTopic.id) - Number(a.id === defaultTopic.id) || a.name.localeCompare(b.name, "zh-CN"));
    const activeId = localStorage.getItem(`${namespace}active`);
    activeTopic = topics.find((topic) => topic.id === activeId) || defaultTopic;
    records = new Set(keys.filter((key) => key.startsWith(recordPrefix())).map((key) => key.slice(recordPrefix().length)));
    storageUsable = true;
    byId("storage-warning").hidden = true;
  } catch {
    showStorageError("当前浏览器无法读取打卡记录，请允许网站存储后刷新。");
  }
}

function showStorageError(message) {
  storageUsable = false;
  byId("storage-warning").textContent = message;
  byId("storage-warning").hidden = false;
}

function selectTopic(topic) {
  try {
    if (topic.id !== defaultTopic.id && !localStorage.getItem(`${namespace}topic.${topic.id}`)) {
      localStorage.setItem(`${namespace}topic.${topic.id}`, topic.name);
    }
    localStorage.setItem(`${namespace}active`, topic.id);
  } catch {
    showStorageError("当前浏览器无法保存打卡主题。请检查网站存储设置。");
    return false;
  }
  selectedMonth = undefined;
  refresh();
  return true;
}

function acceptSharedTopic() {
  const url = new URL(location.href);
  const id = url.searchParams.get("t") || "";
  const name = normalizedName(url.searchParams.get("n") || "");
  const topic = id === defaultTopic.id ? defaultTopic : { id, name };
  if (!/^[a-z0-9-]{1,48}$/.test(topic.id) || !topic.name || !selectTopic(topic)) return;
  url.searchParams.delete("t");
  url.searchParams.delete("n");
  history.replaceState(null, "", url);
}

function streakEndingAt(today) {
  let cursor = records.has(today) ? today : dayAtOffset(today, -1);
  let count = 0;
  while (records.has(cursor)) {
    count += 1;
    cursor = dayAtOffset(cursor, -1);
  }
  return count;
}

function isSleepTopic() {
  return activeTopic.id === defaultTopic.id;
}

function isGiftDay(key) {
  return isSleepTopic() && milestones.some((milestone) => milestone.date === key);
}

function giftStatus(key, today) {
  return `，${milestoneName}，${key <= today ? "已获得" : "到达日期后获得"}`;
}

function rewardCount(today) {
  return milestones.filter((milestone) => milestone.date <= today).length;
}

function appendGiftMarker(cell, earned) {
  const emblem = document.querySelector("#daily-gift .gift-emblem").cloneNode(true);
  cell.classList.add("has-gift");
  cell.classList.toggle("gift-earned", earned);
  cell.append(emblem);
}

function showPraise(index) {
  praiseIndex = index;
  praiseLines.forEach((line, lineIndex) => {
    const current = lineIndex === index;
    line.classList.toggle("praise-current", current);
    line.setAttribute("aria-hidden", String(!current));
  });
}

function updatePraiseTimer() {
  clearInterval(praiseTimer);
  const label = praisePaused ? "继续夸奖轮播" : "暂停夸奖轮播";
  praiseControl.setAttribute("aria-label", label);
  praiseControl.title = label;
  praiseControl.classList.toggle("is-paused", praisePaused);
  if (praisePaused || praisePanel.hidden || document.hidden) return;
  praiseTimer = setInterval(() => showPraise((praiseIndex + 1) % praiseLines.length), 8000);
}

function setPraiseVisible(visible) {
  if (praisePanel.hidden === !visible) return;
  praisePanel.hidden = !visible;
  if (visible) showPraise(0);
  updatePraiseTimer();
}

function renderWeek(today) {
  const date = dateAt(today);
  const monday = dayAtOffset(today, -((date.getUTCDay() + 6) % 7));
  const fragment = document.createDocumentFragment();
  let count = 0;

  for (let offset = 0; offset < 7; offset += 1) {
    const key = dayAtOffset(monday, offset);
    const checked = records.has(key);
    const isToday = key === today;
    const gift = isGiftDay(key);
    if (checked) count += 1;

    const cell = document.createElement("div");
    cell.className = "week-day";
    const weekday = document.createElement("span");
    weekday.textContent = `周${weekdayNames[dateAt(key).getUTCDay()]}`;
    const marker = document.createElement("span");
    marker.className = "week-marker";
    marker.classList.toggle("today", isToday);
    marker.classList.toggle("checked", checked);
    const description = document.createElement("span");
    description.className = "visually-hidden";
    description.textContent = `${isToday ? "今天，" : ""}${Number(key.slice(-2))}日，${checked ? "已打卡" : "未打卡"}${gift ? giftStatus(key, today) : ""}`;
    const visual = document.createElement("span");
    visual.setAttribute("aria-hidden", "true");
    if (checked) visual.className = "icon icon-check";
    else visual.textContent = Number(key.slice(-2));
    marker.append(description, visual);
    if (gift) appendGiftMarker(marker, key <= today);
    cell.append(weekday, marker);
    fragment.append(cell);
  }

  byId("week-days").replaceChildren(fragment);
  byId("week-count").textContent = `${count} / 7 天`;
}

function renderCalendar(today) {
  const first = dateAt(`${selectedMonth}-01`);
  const year = first.getUTCFullYear();
  const month = first.getUTCMonth() + 1;
  const leading = (first.getUTCDay() + 6) % 7;
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const fragment = document.createDocumentFragment();
  byId("calendar-month").textContent = `${year} 年 ${month} 月`;
  byId("next-month").disabled = selectedMonth >= lastCalendarMonth;
  byId("previous-month").disabled = selectedMonth <= firstCalendarMonth;

  for (let i = 0; i < leading; i += 1) {
    const blank = document.createElement("span");
    blank.setAttribute("aria-hidden", "true");
    fragment.append(blank);
  }
  for (let day = 1; day <= lastDay; day += 1) {
    const key = `${selectedMonth}-${String(day).padStart(2, "0")}`;
    const checked = records.has(key);
    const gift = isGiftDay(key);
    const cell = document.createElement("span");
    cell.className = "calendar-day";
    cell.classList.toggle("checked", checked);
    cell.classList.toggle("today", key === today);
    cell.classList.toggle("future", key > today);
    cell.setAttribute("role", "listitem");
    cell.setAttribute("aria-label", `${month}月${day}日，${key === today ? "今天，" : ""}${checked ? "已打卡" : key > today ? "未到日期" : "未打卡"}${gift ? giftStatus(key, today) : ""}`);
    cell.textContent = day;
    if (gift) {
      appendGiftMarker(cell, key <= today);
      cell.id = `milestone-cell-${key}`;
      cell.tabIndex = -1;
    }
    fragment.append(cell);
  }
  byId("calendar-days").replaceChildren(fragment);
}

function refresh() {
  loadStorage();
  const today = todayKey();
  const month = today.slice(0, 7);
  if (!selectedMonth || selectedMonth === displayedToday?.slice(0, 7)) selectedMonth = month;
  displayedToday = today;
  const date = dateAt(today);
  byId("today-label").textContent = `${date.getUTCFullYear()} 年 ${date.getUTCMonth() + 1} 月 ${date.getUTCDate()} 日 · 星期${weekdayNames[date.getUTCDay()]}`;
  const checked = records.has(today);
  const sleepTopic = isSleepTopic();
  const journeyDay = Math.round((date - dateAt(journeyStart)) / 86400000) + 1;
  byId("topic-title").textContent = activeTopic.name;
  byId("hero-status").textContent = checked ? "今日已完成" : "今日待打卡";
  if (sleepTopic) byId("hero-detail").textContent = "准备睡觉时，给今天的早睡打个卡。";
  else byId("hero-detail").textContent = checked ? "今天的进度已保存，明天再来打卡。" : "每天完成一次，记录今天的进度。";
  byId("hero-detail").hidden = sleepTopic && checked;
  setPraiseVisible(sleepTopic && checked);
  byId("journey-day").textContent = `第 ${journeyDay} 天`;
  byId("journey-day").hidden = !sleepTopic || journeyDay < 1;
  byId("daily-gift").hidden = !sleepTopic;
  byId("daily-gift").classList.toggle("earned", checked);
  byId("daily-gift-status").textContent = `已获得奖励 ${rewardCount(today)}/${milestones.length}`;
  renderMilestones(sleepTopic, today);
  byId("check-label").textContent = checked ? "已打卡" : "今日打卡";
  byId("check-in").disabled = checked || !storageUsable;
  byId("streak").textContent = streakEndingAt(today);
  byId("total").textContent = records.size;
  renderWeek(today);
  renderCalendar(today);
}

function changeMonth(offset) {
  if (offset > 0 && selectedMonth >= lastCalendarMonth) return;
  if (offset < 0 && selectedMonth <= firstCalendarMonth) return;
  selectedMonth = monthAtOffset(selectedMonth, offset);
  renderCalendar(displayedToday);
}

function renderMilestones(visible, today) {
  for (const milestone of milestones) {
    const button = byId(`milestone-button-${milestone.day}`);
    button.hidden = !visible;
    const date = dateAt(milestone.date);
    const label = `${date.getUTCFullYear()} 年 ${date.getUTCMonth() + 1} 月 ${date.getUTCDate()} 日`;
    const earned = milestone.date <= today;
    button.querySelector("small").textContent = `第 ${milestone.day} 天 · ${label}${earned ? " · 已获得" : ""}`;
    button.setAttribute("aria-label", `${milestoneName}，第 ${milestone.day} 天，${label}${earned ? "，已获得" : ""}。在日历中查看`);
  }
}

function openMilestone(date) {
  selectedMonth = date.slice(0, 7);
  renderCalendar(displayedToday);
  byId(`milestone-cell-${date}`)?.focus();
}

function checkIn() {
  const today = todayKey();
  const key = `${recordPrefix()}${today}`;
  try {
    if (!localStorage.getItem(key)) localStorage.setItem(key, "1");
  } catch {
    showStorageError("本次签到未保存。请检查浏览器存储空间和设置，再试一次。");
    return;
  }
  refresh();
  byId("check-message").textContent = `${activeTopic.name}，今日打卡成功。`;
}

function openTopics() {
  const fragment = document.createDocumentFragment();
  for (const topic of topics) {
    const button = document.createElement("button");
    const name = document.createElement("span");
    button.type = "button";
    button.className = "topic-option";
    name.className = "topic-name";
    name.textContent = topic.name;
    button.append(name);
    if (topic.id === activeTopic.id) {
      button.setAttribute("aria-current", "true");
      const icon = document.createElement("span");
      icon.className = "icon icon-check";
      icon.setAttribute("aria-hidden", "true");
      button.append(icon);
    }
    button.addEventListener("click", () => {
      if (selectTopic(topic)) topicDialog.close();
      else byId("topic-message").textContent = "主题切换失败，请检查浏览器存储设置。";
    });
    fragment.append(button);
  }
  byId("topic-list").replaceChildren(fragment);
  byId("topic-message").textContent = "";
  topicDialog.showModal();
}

function addTopic(event) {
  event.preventDefault();
  const input = byId("new-topic");
  const name = normalizedName(input.value);
  if (!name) {
    byId("topic-message").textContent = "请填写主题名称。";
    input.focus();
    return;
  }
  const randomId = Array.from(crypto.getRandomValues(new Uint8Array(12)), (byte) => byte.toString(16).padStart(2, "0")).join("");
  if (selectTopic({ id: randomId, name })) {
    input.value = "";
    topicDialog.close();
  } else {
    byId("topic-message").textContent = "主题保存失败，请检查浏览器存储设置。";
  }
}

function shareData() {
  const url = new URL(document.querySelector('link[rel="canonical"]').href);
  if (url.protocol !== "https:" || ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) return null;
  url.searchParams.set("t", activeTopic.id);
  if (activeTopic.id !== defaultTopic.id) url.searchParams.set("n", activeTopic.name);
  return { title: appName, text: `一起打卡「${activeTopic.name}」`, url: url.href };
}

function openShare() {
  const name = activeTopic.name;
  byId("share-topic").textContent = name;
  byId("share-message").textContent = "";
  const link = byId("share-link");
  const data = shareData();
  link.value = data?.url || "";
  byId("copy-link").disabled = !data;
  byId("native-share").hidden = !data || typeof navigator.share !== "function" || (typeof navigator.canShare === "function" && !navigator.canShare(data));
  if (!data) byId("share-message").textContent = "通过公开的 HTTPS 网址打开后，就能分享当前主题。";
  shareDialog.showModal();
}

async function copyShare() {
  const link = byId("share-link");
  try {
    await navigator.clipboard.writeText(link.value);
    byId("share-message").textContent = "公开链接已复制，可以发给朋友。";
  } catch {
    link.focus();
    link.select();
    link.setSelectionRange(0, link.value.length);
    byId("share-message").textContent = "已选中链接，请使用浏览器的复制功能。";
  }
}

async function nativeShare() {
  const link = byId("share-link").value;
  const name = byId("share-topic").textContent;
  try {
    await navigator.share({ title: appName, text: `一起打卡「${name}」`, url: link });
  } catch (error) {
    if (error.name !== "AbortError") byId("share-message").textContent = "系统分享暂不可用，可以复制链接。";
  }
}

byId("check-in").addEventListener("click", checkIn);
byId("manage-button").addEventListener("click", openTopics);
byId("topic-form").addEventListener("submit", addTopic);
byId("previous-month").addEventListener("click", () => changeMonth(-1));
byId("next-month").addEventListener("click", () => changeMonth(1));
for (const milestone of milestones) {
  byId(`milestone-button-${milestone.day}`).addEventListener("click", () => openMilestone(milestone.date));
}
praiseControl.addEventListener("click", () => {
  praisePaused = !praisePaused;
  updatePraiseTimer();
});
reducedMotion.addEventListener("change", (event) => {
  if (event.matches) praisePaused = true;
  updatePraiseTimer();
});
byId("copy-link").addEventListener("click", copyShare);
byId("native-share").addEventListener("click", nativeShare);
document.querySelectorAll("[data-share]").forEach((button) => button.addEventListener("click", openShare));
window.addEventListener("storage", (event) => {
  if (event.key === null || event.key.startsWith(namespace)) refresh();
});
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && displayedToday !== todayKey()) refresh();
  updatePraiseTimer();
});
setInterval(() => {
  if (displayedToday !== todayKey()) refresh();
}, 15000);

if (location.search) acceptSharedTopic();
refresh();
