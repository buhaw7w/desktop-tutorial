/* 中文教學：業主端與後台端共用的送審流程。
 * Model：ProductSubmission 管狀態，SubmissionStore 管瀏覽器暫存。
 * View：只負責畫面。Controller：把按鈕事件轉成狀態變化。
 * 狀態對應 12/5 旅遊商品狀態圖：草稿 → 待審核 → 退回修改／已發布。
 * 資料只存在這台瀏覽器的 localStorage，沒有資料庫，也沒有真正的管理員權限驗證。
 */
"use strict";

class ProductSubmission {
  static LABELS = {draft: "草稿", pending: "待審核", returned: "退回修改", published: "已發布"};
  static CATEGORIES = {tour: "套裝行程", bundle: "機加酒", flight: "機票"};
  #state;
  #returnReason;

  constructor(data = {}) {
    this.id = String(data.id || `SUB-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`);
    this.agency = "範例旅行社 A";
    this.title = String(data.title || "").trim().slice(0, 40);
    this.category = Object.hasOwn(ProductSubmission.CATEGORIES, data.category) ? data.category : "tour";
    this.days = String(data.days ?? "").trim().slice(0, 3);
    this.departDate = String(data.departDate || "").slice(0, 10);
    this.returnDate = String(data.returnDate || "").slice(0, 10);
    this.price = String(data.price ?? "").trim().slice(0, 8);
    this.contact = String(data.contact || "").trim().slice(0, 40);
    this.#state = Object.hasOwn(ProductSubmission.LABELS, data.state) ? data.state : "draft";
    this.#returnReason = String(data.returnReason || "").slice(0, 80);
  }

  get state() { return this.#state; }
  get stateLabel() { return ProductSubmission.LABELS[this.#state]; }
  get returnReason() { return this.#returnReason; }

  // 送審前的完整檢查；回傳錯誤清單，空陣列代表可送審。
  validate() {
    const errors = [];
    const isDate = value => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value));
    if (!this.title) errors.push("請填商品名稱。");
    if (!isDate(this.departDate)) errors.push("請選出發日。");
    if (!isDate(this.returnDate)) errors.push("請選回程日。");
    else if (isDate(this.departDate) && this.returnDate < this.departDate) errors.push("回程日不能早於出發日，請修正日期。");
    if (this.category !== "flight") {
      const days = Number(this.days);
      if (!Number.isInteger(days) || days < 1 || days > 30) errors.push("天數請填 1～30 的整數。");
    }
    const price = Number(this.price);
    if (this.price === "" || !Number.isInteger(price) || price < 0 || price > 1000000) errors.push("報價請填 0～1,000,000 的整數。");
    if (!this.contact) errors.push("請填業者窗口。");
    return errors;
  }

  update(fields) {
    if (this.#state !== "draft") throw new Error("只有草稿可以修改。");
    const next = new ProductSubmission({...this.toJSON(), ...fields});
    Object.assign(this, {title: next.title, category: next.category, days: next.days, departDate: next.departDate,
      returnDate: next.returnDate, price: next.price, contact: next.contact});
  }

  submit() {
    if (this.#state !== "draft") throw new Error("只有草稿可以送審。");
    const errors = this.validate();
    if (errors.length === 0) { this.#state = "pending"; this.#returnReason = ""; }
    return errors;
  }

  approve() {
    if (this.#state !== "pending") throw new Error("只有待審核可以核准。");
    this.#state = "published";
  }

  reject(reason) {
    const text = String(reason || "").trim().slice(0, 80);
    if (this.#state !== "pending") throw new Error("只有待審核可以退回。");
    if (!text) return false;
    this.#state = "returned";
    this.#returnReason = text;
    return true;
  }

  reopen() {
    if (this.#state !== "returned") throw new Error("只有退回的商品可以重新修改。");
    this.#state = "draft";
  }

  toJSON() {
    return {id: this.id, title: this.title, category: this.category, days: this.days, departDate: this.departDate,
      returnDate: this.returnDate, price: this.price, contact: this.contact, state: this.#state, returnReason: this.#returnReason};
  }
}

class SubmissionStore {
  static key = "travel-demo-submissions-v1";
  static load() {
    try {
      const raw = JSON.parse(localStorage.getItem(this.key) || "[]");
      return Array.isArray(raw) ? raw.slice(0, 50).map(item => new ProductSubmission(item)) : [];
    } catch { return []; }
  }
  static save(items) { localStorage.setItem(this.key, JSON.stringify(items)); }
  // 只刪自己的命名鍵，不影響設定頁或其他展示資料。
  static reset() { localStorage.removeItem(this.key); }
}

function node(tag, attrs = {}, ...children) {
  const element = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (key === "class") element.className = value;
    else if (key.startsWith("on")) element.addEventListener(key.slice(2), value);
    else element.setAttribute(key, value);
  }
  for (const child of children) element.append(child);
  return element;
}

function describe(item) {
  const days = item.category === "flight" ? "" : ` · ${item.days || "?"} 天`;
  const price = item.price === "" ? "未填報價" : `NT$${Number(item.price).toLocaleString("zh-TW")}`;
  return `${ProductSubmission.CATEGORIES[item.category]}${days} · ${item.departDate || "未填出發日"} → ${item.returnDate || "未填回程日"} · ${price} · 窗口：${item.contact || "未填"}`;
}

class AgencyView {
  constructor() {
    this.form = document.getElementById("submission-form");
    this.list = document.getElementById("submission-list");
    this.errors = document.getElementById("form-errors");
    this.status = document.getElementById("agency-status");
  }
  read() {
    const data = new FormData(this.form);
    return Object.fromEntries(["title", "category", "days", "departDate", "returnDate", "price", "contact"].map(key => [key, data.get(key) ?? ""]));
  }
  fill(item) {
    for (const key of ["title", "category", "days", "departDate", "returnDate", "price", "contact"]) this.form.elements[key].value = item ? item[key] : (key === "category" ? "tour" : "");
    this.form.dataset.editing = item ? item.id : "";
    document.getElementById("save-draft").textContent = item ? "更新草稿" : "儲存草稿";
  }
  showErrors(messages) {
    this.errors.replaceChildren(...messages.map(message => node("li", {}, message)));
    this.errors.hidden = messages.length === 0;
  }
  say(message) { this.status.textContent = message; }
  render(items, handlers) {
    this.list.replaceChildren(...(items.length ? items.map(item => this.row(item, handlers)) : [node("p", {class: "muted"}, "目前沒有商品。先在左側儲存一份草稿。")]));
  }
  row(item, handlers) {
    const actions = [];
    if (item.state === "draft") {
      actions.push(node("button", {type: "button", class: "quiet-button", onclick: () => handlers.edit(item.id)}, "編輯"));
      actions.push(node("button", {type: "button", class: "primary", onclick: () => handlers.submit(item.id)}, "送審"));
      actions.push(node("button", {type: "button", class: "quiet-button", onclick: () => handlers.remove(item.id)}, "刪除"));
    } else if (item.state === "returned") {
      actions.push(node("button", {type: "button", class: "primary", onclick: () => handlers.reopen(item.id)}, "開始修改"));
    }
    const note = item.state === "returned" ? node("p", {class: "form-error"}, `退回原因：${item.returnReason}`)
      : item.state === "pending" ? node("p", {class: "muted small"}, "已送出，等待管理員審核。")
      : item.state === "published" ? node("p", {class: "muted small"}, "管理員已核准。此展示不會把商品加入旅客端商品列表。") : null;
    return node("article", {class: "workflow-card"},
      node("div", {class: "workflow-head"}, node("h3", {}, item.title || "（未命名）"), node("span", {class: `state-badge state-${item.state}`}, item.stateLabel)),
      node("p", {class: "muted small"}, describe(item)), ...(note ? [note] : []), node("div", {class: "workflow-actions"}, ...actions));
  }
}

class AgencyController {
  constructor(view) { this.view = view; this.items = SubmissionStore.load(); }
  bind() {
    this.refresh();
    this.view.form.addEventListener("submit", event => { event.preventDefault(); this.saveDraft(); });
    document.getElementById("reset-form").addEventListener("click", () => { this.view.fill(null); this.view.showErrors([]); });
    document.getElementById("clear-demo").addEventListener("click", () => {
      try { SubmissionStore.reset(); this.items = []; this.view.fill(null); this.view.showErrors([]); this.view.say("已清除這台瀏覽器的展示資料。"); this.refresh(); }
      catch { this.view.say("瀏覽器無法清除資料，請檢查儲存權限。"); }
    });
  }
  handlers() {
    return {edit: id => this.edit(id), submit: id => this.submit(id), remove: id => this.remove(id), reopen: id => this.reopen(id)};
  }
  find(id) { return this.items.find(item => item.id === id); }
  persist() {
    try { SubmissionStore.save(this.items); return true; }
    catch { this.view.say("瀏覽器無法儲存資料，目前變更僅供預覽。"); return false; }
  }
  refresh() { this.view.render(this.items, this.handlers()); }
  saveDraft() {
    const values = this.view.read();
    if (!String(values.title).trim()) { this.view.showErrors(["草稿至少要有商品名稱。"]); return; }
    const editingId = this.view.form.dataset.editing;
    const existing = editingId && this.find(editingId);
    if (existing) existing.update(values); else this.items.push(new ProductSubmission(values));
    this.view.showErrors([]);
    if (this.persist()) this.view.say("草稿已儲存在這台瀏覽器。送審前不會進入審核清單。");
    this.view.fill(null);
    this.refresh();
  }
  edit(id) { const item = this.find(id); if (item) { this.view.fill(item); this.view.say("已載入草稿，修改後按「更新草稿」。"); } }
  submit(id) {
    const item = this.find(id);
    if (!item) return;
    const errors = item.submit();
    this.view.showErrors(errors);
    if (errors.length) { this.edit(id); this.view.say("資料不完整或無效，已保留草稿，請修正後再送審。"); return; }
    if (this.persist()) this.view.say("已送審，狀態變為待審核。請到後台端查看。");
    this.view.fill(null);
    this.refresh();
  }
  remove(id) { this.items = this.items.filter(item => item.id !== id); this.persist(); this.view.fill(null); this.refresh(); }
  reopen(id) { const item = this.find(id); if (item) { item.reopen(); this.persist(); this.refresh(); this.edit(id); } }
}

class AdminView {
  constructor() {
    this.pending = document.getElementById("pending-list");
    this.done = document.getElementById("done-list");
    this.status = document.getElementById("admin-status");
  }
  say(message) { this.status.textContent = message; }
  render(items, handlers) {
    const pending = items.filter(item => item.state === "pending");
    const done = items.filter(item => item.state === "published" || item.state === "returned");
    this.pending.replaceChildren(...(pending.length ? pending.map(item => this.pendingRow(item, handlers))
      : [node("p", {class: "muted"}, "目前沒有待審商品。請先到業主端送審一筆。")]));
    this.done.replaceChildren(...(done.length ? done.map(item => node("article", {class: "workflow-card"},
      node("div", {class: "workflow-head"}, node("h3", {}, item.title), node("span", {class: `state-badge state-${item.state}`}, item.stateLabel)),
      node("p", {class: "muted small"}, describe(item)),
      ...(item.state === "returned" ? [node("p", {class: "muted small"}, `退回原因：${item.returnReason}`)] : []))) : [node("p", {class: "muted"}, "尚無已處理商品。")]));
  }
  pendingRow(item, handlers) {
    const reason = node("input", {type: "text", maxlength: "80", "aria-label": `退回原因：${item.title}`, placeholder: "退回時必填，例如：回程日需確認"});
    const error = node("p", {class: "form-error", hidden: ""});
    return node("article", {class: "workflow-card"},
      node("div", {class: "workflow-head"}, node("h3", {}, item.title), node("span", {class: `state-badge state-${item.state}`}, item.stateLabel)),
      node("p", {class: "muted small"}, describe(item)),
      node("p", {class: "muted small"}, "審核重點：來源、日期、報價、業者窗口。"),
      reason, error,
      node("div", {class: "workflow-actions"},
        node("button", {type: "button", class: "primary", onclick: () => handlers.approve(item.id)}, "核准發布"),
        node("button", {type: "button", class: "quiet-button", onclick: () => {
          if (!handlers.reject(item.id, reason.value)) { error.textContent = "退回需要填原因，才能讓業者知道如何修正。"; error.hidden = false; reason.focus(); }
        }}, "退回修改")));
  }
}

class AdminController {
  constructor(view) { this.view = view; }
  bind() { this.refresh(); window.addEventListener("storage", () => this.refresh()); }
  refresh() {
    this.items = SubmissionStore.load();
    this.view.render(this.items, {
      approve: id => this.decide(id, item => { item.approve(); return true; }, "已核准並發布（此展示只更新狀態）。"),
      reject: (id, reason) => this.decide(id, item => item.reject(reason), "已退回，業者可看到原因。")
    });
  }
  decide(id, action, message) {
    const item = this.items.find(entry => entry.id === id);
    if (!item) return false;
    if (!action(item)) return false;
    try { SubmissionStore.save(this.items); this.view.say(message); }
    catch { this.view.say("瀏覽器無法儲存資料，目前變更僅供預覽。"); }
    this.refresh();
    return true;
  }
}

if (document.body.dataset.page === "agency") new AgencyController(new AgencyView()).bind();
else if (document.body.dataset.page === "admin") new AdminController(new AdminView()).bind();
