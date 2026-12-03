import { c as e } from "react/compiler-runtime";
import { Fragment as t, jsx as n, jsxs as r } from "react/jsx-runtime";
import * as i from "react";
import a, { Children as o, Fragment as s, cloneElement as c, createContext as l, createElement as u, forwardRef as d, isValidElement as f, memo as p, use as m, useCallback as h, useContext as g, useDebugValue as _, useEffect as v, useId as y, useLayoutEffect as b, useMemo as x, useRef as S, useState as C, useSyncExternalStore as w, useSyncExternalStore as T } from "react";
import * as E from "react-dom";
// \0rolldown/runtime.js
var D = Object.create, O = Object.defineProperty, k = Object.getOwnPropertyDescriptor, ee = Object.getOwnPropertyNames, A = Object.getPrototypeOf, j = Object.prototype.hasOwnProperty, M = (e, t, n) => () => {
	if (n) throw n[0];
	try {
		return e && (t = e(e = 0)), t;
	} catch (e) {
		throw n = [e], e;
	}
}, te = (e, t) => () => (t || (e((t = { exports: {} }).exports, t, t.exports), e = null), t.exports), N = (e, t) => {
	let n = {};
	for (var r in e) O(n, r, {
		get: e[r],
		enumerable: !0
	});
	return t || O(n, Symbol.toStringTag, { value: "Module" }), n;
}, P = (e, t, n, r) => {
	if (t && typeof t == "object" || typeof t == "function") for (var i = ee(t), a = 0, o = i.length, s; a < o; a++) s = i[a], !j.call(e, s) && s !== n && O(e, s, {
		get: ((e) => t[e]).bind(null, s),
		enumerable: !(r = k(t, s)) || r.enumerable
	});
	return e;
}, ne = (e, t, n) => (n = e == null ? {} : D(A(e)), P(t || !e || !e.__esModule || !j.call(e, "default") ? O(n, "default", {
	value: e,
	enumerable: !0
}) : n, e));
// ../../node_modules/.pnpm/generaltranslation@9.5.9/node_modules/generaltranslation/dist/diagnostics-DKA2SkZB.mjs
function re(e) {
	let t = e.trim();
	return t ? /[.!?)]$/.test(t) ? t : `${t}.` : "";
}
function ie(e) {
	let t = e.trim(), n = t.length;
	for (; n > 0;) {
		let e = t[n - 1];
		if (e !== "." && e !== "!" && e !== "?") break;
		--n;
	}
	return t.slice(0, n);
}
function ae(e) {
	if (!e) return "";
	let t = Array.isArray(e) ? e.join(", ") : e;
	return t.trim() ? re(`Details: ${t}`) : "";
}
function oe(e) {
	if (e != null) return String(e);
}
function F({ source: e, severity: t, whatHappened: n, reassurance: r, why: i, fix: a, wayOut: o, details: s, docsUrl: c }) {
	let l = e ? t ? `${e} ${t}:` : `${e}:` : t ? `${t}:` : "", u = i ? `${ie(n)} because ${ie(i)}` : n, d = !!a && !!o && /^[a-z]/.test(ie(o)), f = [
		u,
		r,
		d ? `${ie(a)}, or ${ie(o)}` : a,
		d ? void 0 : o,
		ae(s)
	].filter((e) => !!e).map(re);
	c && f.push(`Learn more: ${c}`);
	let p = f.join(" ");
	return l ? `${l} ${p}` : p;
}
// ../../node_modules/.pnpm/@noble+hashes@2.4.0/node_modules/@noble/hashes/_u64.js
var se = (e) => e / 2 ** 32 | 0, ce = (e) => e >>> 0;
function le(e, t, n, r) {
	let i = se(n), a = ce(n);
	e.setUint32(t, r ? a : i, r), e.setUint32(t + 4, r ? i : a, r);
}
// ../../node_modules/.pnpm/@noble+hashes@2.4.0/node_modules/@noble/hashes/utils.js
function ue(e) {
	return e instanceof Uint8Array || ArrayBuffer.isView(e) && e.constructor.name === "Uint8Array" && "BYTES_PER_ELEMENT" in e && e.BYTES_PER_ELEMENT === 1;
}
var de = (e) => e ? `"${e}" ` : "";
function fe(e, t = "") {
	if (typeof e != "number") throw TypeError(de(t) + "expected number, got " + typeof e);
	if (!Number.isSafeInteger(e) || e < 0) throw RangeError(de(t) + "expected integer >= 0, got " + e);
	return e;
}
function pe(e, t, n = "") {
	if (ue(e) && (t === void 0 || e.length === t)) return e;
	t !== void 0 && fe(t, "length");
	let r = ue(e), i = t === void 0 ? "" : ` of length ${t}`, a = r ? `length=${e.length}` : `type=${typeof e}`, o = de(n) + "expected Uint8Array" + i + ", got " + a;
	throw r ? RangeError(o) : TypeError(o);
}
var me = (e, t) => {
	if (typeof e != "object" || !e || Array.isArray(e)) throw TypeError((t === "object" ? "" : `"${t}" `) + "expected object, got type=" + typeof e);
}, he = (e, t) => {
	me(e, t);
	let n = Object.getPrototypeOf(e);
	if (n !== Object.prototype && n !== null) throw TypeError(`"${t}" expected plain object`);
	if (Object.hasOwn(e, "__proto__")) throw TypeError(`"${t}.__proto__" is not allowed`);
};
function ge(e, t = !0) {
	if (e.destroyed) throw Error("hash was destroyed");
	if (t && e.finished) throw Error("digest() was already called");
}
function _e(e, t) {
	pe(e, void 0, "output");
	let n = t.outputLen;
	if (!(e.length >= n)) throw RangeError("\"output\" expected length >= " + n);
}
function ve(...e) {
	for (let t = 0; t < e.length; t++) e[t].fill(0);
}
function ye(e) {
	return new DataView(e.buffer, e.byteOffset, e.byteLength);
}
function be(e, t) {
	return e << 32 - t | e >>> t;
}
var xe = typeof Uint8Array.from([]).toHex == "function" && typeof Uint8Array.fromHex == "function", Se = /* @__PURE__ */ Array.from({ length: 256 }, (e, t) => t.toString(16).padStart(2, "0"));
function Ce(e) {
	if (pe(e), xe) return e.toHex();
	let t = "";
	for (let n = 0; n < e.length; n++) t += Se[e[n]];
	return t;
}
function we(e) {
	if (typeof e != "string") throw TypeError("string expected");
	let t = new TextEncoder().encode(e);
	try {
		return new Uint8Array(t);
	} finally {
		ve(t);
	}
}
function Te(e, t, n = "opts") {
	return he(e, "defaults"), t !== void 0 && he(t, n), Object.assign(Object.create(null), e, t);
}
function Ee(e, t = {}) {
	if (typeof e != "function") throw TypeError("\"hashCons\" expected function, got type=" + typeof e);
	t = Te({}, t, "info");
	let n = (t, n) => e(n).update(t).digest(), r = e(void 0);
	return n.outputLen = r.outputLen, n.blockLen = r.blockLen, n.canXOF = r.canXOF, n.create = (t) => e(t), Object.assign(n, t), Object.freeze(n);
}
var De = (e) => ({ oid: Uint8Array.from([
	6,
	9,
	96,
	134,
	72,
	1,
	101,
	3,
	4,
	2,
	e
]) });
// ../../node_modules/.pnpm/@noble+hashes@2.4.0/node_modules/@noble/hashes/_md.js
function Oe(e, t, n) {
	return e & t ^ ~e & n;
}
function ke(e, t, n) {
	return e & t ^ e & n ^ t & n;
}
var Ae = class {
	blockLen;
	outputLen;
	canXOF = !1;
	padOffset;
	isLE;
	buffer;
	view;
	finished = !1;
	length = 0;
	pos = 0;
	destroyed = !1;
	constructor(e, t, n, r) {
		this.blockLen = e, this.outputLen = t, this.padOffset = n, this.isLE = r, this.buffer = new Uint8Array(e), this.view = ye(this.buffer);
	}
	update(e) {
		ge(this), pe(e);
		let { view: t, buffer: n, blockLen: r } = this, i = e.length, a = !1;
		for (let o = 0; o < i;) {
			let s = Math.min(r - this.pos, i - o);
			if (s === r) {
				let t = ye(e);
				for (; r <= i - o; o += r) this.process(t, o);
				a = !0;
			} else n.set(o === 0 && s === i ? e : e.subarray(o, o + s), this.pos), this.pos += s, o += s, this.pos === r && (this.process(t, 0), this.pos = 0, a = !0);
		}
		return this.length += e.length, a && this.roundClean(), this;
	}
	digestInto(e) {
		ge(this), _e(e, this), this.finished = !0;
		let { buffer: t, view: n, blockLen: r, isLE: i } = this, { pos: a } = this;
		t[a++] = 128, t.fill(0, a), this.padOffset > r - a && (this.process(n, 0), t.fill(0)), le(n, r - 8, this.length * 8, i), this.process(n, 0), this.roundClean();
		let o = e === t ? n : ye(e), s = this.outputLen, c = s / 4, l = this.get();
		if (s % 4 || c > l.length) throw Error("invalid outputLen");
		for (let e = 0; e < c; e++) o.setUint32(4 * e, l[e], i);
	}
	digest() {
		let { buffer: e, outputLen: t } = this;
		this.digestInto(e);
		let n = e.slice(0, t);
		return this.destroy(), n;
	}
	_cloneIntoMeta(e) {
		let { buffer: t, length: n, finished: r, destroyed: i, pos: a } = this;
		return e.destroyed = i, e.finished = r, e.length = n, e.pos = a, a && e.buffer.set(t), e;
	}
	clone() {
		return this._cloneInto();
	}
}, je = /* @__PURE__ */ Uint32Array.from([
	1779033703,
	3144134277,
	1013904242,
	2773480762,
	1359893119,
	2600822924,
	528734635,
	1541459225
]), Me = /* @__PURE__ */ Uint32Array.from([
	1116352408,
	1899447441,
	3049323471,
	3921009573,
	961987163,
	1508970993,
	2453635748,
	2870763221,
	3624381080,
	310598401,
	607225278,
	1426881987,
	1925078388,
	2162078206,
	2614888103,
	3248222580,
	3835390401,
	4022224774,
	264347078,
	604807628,
	770255983,
	1249150122,
	1555081692,
	1996064986,
	2554220882,
	2821834349,
	2952996808,
	3210313671,
	3336571891,
	3584528711,
	113926993,
	338241895,
	666307205,
	773529912,
	1294757372,
	1396182291,
	1695183700,
	1986661051,
	2177026350,
	2456956037,
	2730485921,
	2820302411,
	3259730800,
	3345764771,
	3516065817,
	3600352804,
	4094571909,
	275423344,
	430227734,
	506948616,
	659060556,
	883997877,
	958139571,
	1322822218,
	1537002063,
	1747873779,
	1955562222,
	2024104815,
	2227730452,
	2361852424,
	2428436474,
	2756734187,
	3204031479,
	3329325298
]), Ne = /* @__PURE__ */ new Uint32Array(64), Pe = class extends Ae {
	A = 0;
	B = 0;
	C = 0;
	D = 0;
	E = 0;
	F = 0;
	G = 0;
	H = 0;
	constructor(e, t) {
		super(64, e, 8, !1), this.A = t[0] | 0, this.B = t[1] | 0, this.C = t[2] | 0, this.D = t[3] | 0, this.E = t[4] | 0, this.F = t[5] | 0, this.G = t[6] | 0, this.H = t[7] | 0;
	}
	get() {
		let { A: e, B: t, C: n, D: r, E: i, F: a, G: o, H: s } = this;
		return [
			e,
			t,
			n,
			r,
			i,
			a,
			o,
			s
		];
	}
	set(e, t, n, r, i, a, o, s) {
		this.A = e | 0, this.B = t | 0, this.C = n | 0, this.D = r | 0, this.E = i | 0, this.F = a | 0, this.G = o | 0, this.H = s | 0;
	}
	_cloneInto(e) {
		return (e ||= new this.constructor()).set(...this.get()), this._cloneIntoMeta(e);
	}
	process(e, t) {
		for (let n = 0; n < 16; n++, t += 4) Ne[n] = e.getUint32(t, !1);
		for (let e = 16; e < 64; e++) {
			let t = Ne[e - 15], n = Ne[e - 2], r = be(t, 7) ^ be(t, 18) ^ t >>> 3, i = be(n, 17) ^ be(n, 19) ^ n >>> 10;
			Ne[e] = i + Ne[e - 7] + r + Ne[e - 16] | 0;
		}
		let { A: n, B: r, C: i, D: a, E: o, F: s, G: c, H: l } = this;
		for (let e = 0; e < 64; e++) {
			let t = be(o, 6) ^ be(o, 11) ^ be(o, 25), u = l + t + Oe(o, s, c) + Me[e] + Ne[e] | 0, d = (be(n, 2) ^ be(n, 13) ^ be(n, 22)) + ke(n, r, i) | 0;
			l = c, c = s, s = o, o = a + u | 0, a = i, i = r, r = n, n = u + d | 0;
		}
		n = n + this.A | 0, r = r + this.B | 0, i = i + this.C | 0, a = a + this.D | 0, o = o + this.E | 0, s = s + this.F | 0, c = c + this.G | 0, l = l + this.H | 0, this.set(n, r, i, a, o, s, c, l);
	}
	roundClean() {
		ve(Ne);
	}
	destroy() {
		this.destroyed = !0, this.set(0, 0, 0, 0, 0, 0, 0, 0), ve(this.buffer);
	}
}, Fe = class extends Pe {
	constructor() {
		super(32, je);
	}
}, Ie = /* @__PURE__ */ Ee(() => new Fe(), /* @__PURE__ */ De(1));
// ../../node_modules/.pnpm/generaltranslation@9.5.9/node_modules/generaltranslation/dist/id-B2wA7-S-.mjs
function Le(e) {
	if (e === void 0) return;
	if (e === null) return "null";
	if (typeof e == "number") return isFinite(e) ? "" + e : "null";
	if (typeof e != "object") return JSON.stringify(e);
	if (Array.isArray(e)) {
		let t = "[";
		for (let n = 0; n < e.length; n++) n && (t += ","), t += Le(e[n]) || "null";
		return t + "]";
	}
	let t = Object.keys(e).sort(), n = "";
	for (let r of t) {
		let t = Le(e[r]);
		t && (n && (n += ","), n += JSON.stringify(r) + ":" + t);
	}
	return "{" + n + "}";
}
function Re(e) {
	return Le(e) ?? "";
}
function ze(e) {
	let t = e;
	if (t && typeof t == "object" && typeof t.k == "string") {
		let e = Object.keys(t);
		if (e.length === 1 || e.length === 2 && (typeof t.i == "number" || typeof t.v == "string") || e.length === 3 && typeof t.v == "string" && typeof t.i == "number") return !0;
	}
	return !1;
}
function Be(e) {
	return Ce(Ie(we(e))).slice(0, 16);
}
function Ve({ source: e, context: t, id: n, maxChars: r, requiresReview: i, dataFormat: a, fileFormat: o }, s = Be) {
	let c;
	return c = a === "JSX" ? Ue(e) : e, s(Re({
		source: c,
		...n && { id: n },
		...t && { context: t },
		...r != null && { maxChars: Math.abs(r) },
		...i === !0 && { requiresReview: !0 },
		...a && { dataFormat: a },
		...o && { fileFormat: o }
	}));
}
var He = (e) => {
	if (e && typeof e == "object") {
		let t = {};
		if ("c" in e && e.c && (t.c = Ue(e.c)), "d" in e) {
			let n = e?.d;
			n?.b && (t.b = Object.fromEntries(Object.entries(n.b).map(([e, t]) => [e, Ue(t)]))), n?.t && (t.t = n.t);
		}
		return ze(e) ? {
			k: e.k,
			...e.v && { v: e.v }
		} : t;
	}
	return e;
};
function Ue(e) {
	return Array.isArray(e) ? e.map(He) : He(e);
}
// ../../node_modules/.pnpm/@generaltranslation+api@0.5.6/node_modules/@generaltranslation/api/dist/index.mjs
var We = (e) => e.client.post({
	security: [{
		scheme: "bearer",
		type: "http"
	}, {
		scheme: "bearer",
		type: "http"
	}],
	url: "/v2/translate",
	...e,
	headers: {
		"Content-Type": "application/json",
		...e.headers
	}
}), Ge = 3, Ke = 500, qe = 6e4, Je = /* @__PURE__ */ new Set([
	"GET",
	"HEAD",
	"OPTIONS",
	"PUT",
	"DELETE"
]), Ye = 6e4;
function Xe({ fetch: e = globalThis.fetch, timeoutMs: t = Ye } = {}) {
	return async (n, r) => {
		if (t === !1) return e(n, r);
		let i = new Request(n, r), a = new AbortController(), o = () => a.abort(i.signal.reason);
		i.signal.aborted ? o() : i.signal.addEventListener("abort", o, { once: !0 });
		let s = /* @__PURE__ */ Error(`Request timed out after ${t}ms`), c = setTimeout(() => a.abort(s), t);
		try {
			return await e(new Request(i, { signal: a.signal }), { signal: a.signal });
		} finally {
			clearTimeout(c), i.signal.removeEventListener("abort", o);
		}
	};
}
var Ze = (e) => new Promise((t) => setTimeout(t, e));
function Qe(e) {
	if (!e) return;
	let t = Number(e.split(",")[0].split(";")[0].trim());
	return Number.isFinite(t) && t >= 0 ? t * 1e3 : void 0;
}
function $e(e) {
	let t = Qe(e);
	if (t !== void 0) return t;
	if (!e) return;
	let n = Date.parse(e);
	return Number.isNaN(n) ? void 0 : Math.max(n - Date.now(), 0);
}
function et(e, t, n) {
	return e?.status === 429 ? $e(e.headers.get("Retry-After")) ?? Qe(e.headers.get("RateLimit-Reset")) ?? qe : Ke * (n === "linear" ? t + 1 : 2 ** t);
}
function tt({ fetch: e = globalThis.fetch, retryPolicy: t = "exponential" } = {}) {
	return async (n, r) => {
		let i = new Request(n, r), a = t === "none" ? 0 : Ge, o = Je.has(i.method);
		for (let n = 0; n <= a; n++) {
			let r;
			try {
				r = await e(i.clone());
			} catch (e) {
				if (i.signal.aborted || n === a || !o) throw e;
			}
			if (r && r.status !== 429 && (r.status < 500 || !o) || r && n === a) return r;
			if (i.signal.aborted) {
				if (r) return r;
				throw i.signal.reason;
			}
			r?.body?.cancel(), await Ze(et(r, n, t));
		}
		throw Error("Max retries exceeded");
	};
}
var nt = { bodySerializer: (e) => JSON.stringify(e, (e, t) => typeof t == "bigint" ? t.toString() : t) }, rt = ({ onRequest: e, onSseError: t, onSseEvent: n, responseTransformer: r, responseValidator: i, sseDefaultRetryDelay: a, sseMaxRetryAttempts: o, sseMaxRetryDelay: s, sseSleepFn: c, url: l, ...u }) => {
	let d, f = c ?? ((e) => new Promise((t) => setTimeout(t, e)));
	return { stream: async function* () {
		let c = a ?? 3e3, p = 0, m = u.signal ?? new AbortController().signal;
		for (; !m.aborted;) {
			p++;
			let a = u.headers instanceof Headers ? u.headers : new Headers(u.headers);
			d !== void 0 && a.set("Last-Event-ID", d);
			try {
				let t = {
					redirect: "follow",
					...u,
					body: u.serializedBody,
					headers: a,
					signal: m
				}, o = new Request(l, t);
				e && (o = await e(l, t));
				let s = await (u.fetch ?? globalThis.fetch)(o);
				if (!s.ok) throw Error(`SSE failed: ${s.status} ${s.statusText}`);
				if (!s.body) throw Error("No body in SSE response");
				let f = s.body.pipeThrough(new TextDecoderStream()).getReader(), p = "", h = () => {
					try {
						f.cancel();
					} catch {}
				};
				m.addEventListener("abort", h);
				try {
					for (;;) {
						let { done: e, value: t } = await f.read();
						if (e) break;
						p += t;
						let a = p.split("\n\n");
						p = a.pop() ?? "";
						for (let e of a) {
							let t = e.split("\n"), a = [], o;
							for (let e of t) if (e.startsWith("data:")) a.push(e.replace(/^data:\s*/, ""));
							else if (e.startsWith("event:")) o = e.replace(/^event:\s*/, "");
							else if (e.startsWith("id:")) d = e.replace(/^id:\s*/, "");
							else if (e.startsWith("retry:")) {
								let t = Number.parseInt(e.replace(/^retry:\s*/, ""), 10);
								Number.isNaN(t) || (c = t);
							}
							let s, l = !1;
							if (a.length) {
								let e = a.join("\n");
								try {
									s = JSON.parse(e), l = !0;
								} catch {
									s = e;
								}
							}
							l && (i && await i(s), r && (s = await r(s))), n?.({
								data: s,
								event: o,
								id: d,
								retry: c
							}), a.length && (yield s);
						}
					}
				} finally {
					m.removeEventListener("abort", h), f.releaseLock();
				}
				break;
			} catch (e) {
				if (t?.(e), o !== void 0 && p >= o) break;
				await f(Math.min(c * 2 ** (p - 1), s ?? 3e4));
			}
		}
	}() };
}, it = (e) => {
	switch (e) {
		case "label": return ".";
		case "matrix": return ";";
		case "simple": return ",";
		default: return "&";
	}
}, at = (e) => {
	switch (e) {
		case "form": return ",";
		case "pipeDelimited": return "|";
		case "spaceDelimited": return "%20";
		default: return ",";
	}
}, ot = (e) => {
	switch (e) {
		case "label": return ".";
		case "matrix": return ";";
		case "simple": return ",";
		default: return "&";
	}
}, st = ({ allowReserved: e, explode: t, name: n, style: r, value: i }) => {
	if (!t) {
		let t = (e ? i : i.map((e) => encodeURIComponent(e))).join(at(r));
		switch (r) {
			case "label": return `.${t}`;
			case "matrix": return `;${n}=${t}`;
			case "simple": return t;
			default: return `${n}=${t}`;
		}
	}
	let a = it(r), o = i.map((t) => r === "label" || r === "simple" ? e ? t : encodeURIComponent(t) : ct({
		allowReserved: e,
		name: n,
		value: t
	})).join(a);
	return r === "label" || r === "matrix" ? a + o : o;
}, ct = ({ allowReserved: e, name: t, value: n }) => {
	if (n == null) return "";
	if (typeof n == "object") throw Error("Deeply-nested arrays/objects aren’t supported. Provide your own `querySerializer()` to handle these.");
	return `${t}=${e ? n : encodeURIComponent(n)}`;
}, lt = ({ allowReserved: e, explode: t, name: n, style: r, value: i, valueOnly: a }) => {
	if (i instanceof Date) return a ? i.toISOString() : `${n}=${i.toISOString()}`;
	if (r !== "deepObject" && !t) {
		let t = [];
		Object.entries(i).forEach(([n, r]) => {
			t = [
				...t,
				n,
				e ? r : encodeURIComponent(r)
			];
		});
		let a = t.join(",");
		switch (r) {
			case "form": return `${n}=${a}`;
			case "label": return `.${a}`;
			case "matrix": return `;${n}=${a}`;
			default: return a;
		}
	}
	let o = ot(r), s = Object.entries(i).map(([t, i]) => ct({
		allowReserved: e,
		name: r === "deepObject" ? `${n}[${t}]` : t,
		value: i
	})).join(o);
	return r === "label" || r === "matrix" ? o + s : s;
}, ut = /\{[^{}]+\}/g, dt = ({ path: e, url: t }) => {
	let n = t, r = t.match(ut);
	if (r) for (let t of r) {
		let r = !1, i = t.substring(1, t.length - 1), a = "simple";
		i.endsWith("*") && (r = !0, i = i.substring(0, i.length - 1)), i.startsWith(".") ? (i = i.substring(1), a = "label") : i.startsWith(";") && (i = i.substring(1), a = "matrix");
		let o = e[i];
		if (o == null) continue;
		if (Array.isArray(o)) {
			n = n.replace(t, st({
				explode: r,
				name: i,
				style: a,
				value: o
			}));
			continue;
		}
		if (typeof o == "object") {
			n = n.replace(t, lt({
				explode: r,
				name: i,
				style: a,
				value: o,
				valueOnly: !0
			}));
			continue;
		}
		if (a === "matrix") {
			n = n.replace(t, `;${ct({
				name: i,
				value: o
			})}`);
			continue;
		}
		let s = encodeURIComponent(a === "label" ? `.${o}` : o);
		n = n.replace(t, s);
	}
	return n;
}, ft = ({ baseUrl: e, path: t, query: n, querySerializer: r, url: i }) => {
	let a = i.startsWith("/") ? i : `/${i}`, o = (e ?? "") + a;
	t && (o = dt({
		path: t,
		url: o
	}));
	let s = n ? r(n) : "";
	return s.startsWith("?") && (s = s.substring(1)), s && (o += `?${s}`), o;
};
function pt(e) {
	let t = e.body !== void 0;
	if (t && e.bodySerializer) return "serializedBody" in e ? e.serializedBody !== void 0 && e.serializedBody !== "" ? e.serializedBody : null : e.body === "" ? null : e.body;
	if (t) return e.body;
}
var mt = async (e, t) => {
	let n = typeof t == "function" ? await t(e) : t;
	if (n) return e.scheme === "bearer" ? `Bearer ${n}` : e.scheme === "basic" ? `Basic ${btoa(n)}` : n;
}, ht = ({ parameters: e = {}, ...t } = {}) => (n) => {
	let r = [];
	if (n && typeof n == "object") for (let i in n) {
		let a = n[i];
		if (a == null) continue;
		let o = e[i] || t;
		if (Array.isArray(a)) {
			let e = st({
				allowReserved: o.allowReserved,
				explode: !0,
				name: i,
				style: "form",
				value: a,
				...o.array
			});
			e && r.push(e);
		} else if (typeof a == "object") {
			let e = lt({
				allowReserved: o.allowReserved,
				explode: !0,
				name: i,
				style: "deepObject",
				value: a,
				...o.object
			});
			e && r.push(e);
		} else {
			let e = ct({
				allowReserved: o.allowReserved,
				name: i,
				value: a
			});
			e && r.push(e);
		}
	}
	return r.join("&");
}, gt = (e) => {
	if (!e) return "stream";
	let t = e.split(";")[0]?.trim();
	if (t) {
		if (t.startsWith("application/json") || t.endsWith("+json")) return "json";
		if (t === "multipart/form-data") return "formData";
		if ([
			"application/",
			"audio/",
			"image/",
			"video/"
		].some((e) => t.startsWith(e))) return "blob";
		if (t.startsWith("text/")) return "text";
	}
}, _t = (e, t) => t ? !!(e.headers.has(t) || e.query?.[t] || e.headers.get("Cookie")?.includes(`${t}=`)) : !1, vt = async ({ security: e, ...t }) => {
	for (let n of e) {
		if (_t(t, n.name)) continue;
		let e = await mt(n, t.auth);
		if (!e) continue;
		let r = n.name ?? "Authorization";
		switch (n.in) {
			case "query":
				t.query ||= {}, t.query[r] = e;
				break;
			case "cookie":
				t.headers.append("Cookie", `${r}=${e}`);
				break;
			default: t.headers.set(r, e);
		}
	}
}, yt = (e) => ft({
	baseUrl: e.baseUrl,
	path: e.path,
	query: e.query,
	querySerializer: typeof e.querySerializer == "function" ? e.querySerializer : ht(e.querySerializer),
	url: e.url
}), bt = (e, t) => {
	let n = {
		...e,
		...t
	};
	return n.baseUrl?.endsWith("/") && (n.baseUrl = n.baseUrl.substring(0, n.baseUrl.length - 1)), n.headers = St(e.headers, t.headers), n;
}, xt = (e) => {
	let t = [];
	return e.forEach((e, n) => {
		t.push([n, e]);
	}), t;
}, St = (...e) => {
	let t = new Headers();
	for (let n of e) {
		if (!n) continue;
		let e = n instanceof Headers ? xt(n) : Object.entries(n);
		for (let [n, r] of e) if (r === null) t.delete(n);
		else if (Array.isArray(r)) for (let e of r) t.append(n, e);
		else r !== void 0 && t.set(n, typeof r == "object" ? JSON.stringify(r) : r);
	}
	return t;
}, Ct = class {
	fns = [];
	clear() {
		this.fns = [];
	}
	eject(e) {
		let t = this.getInterceptorIndex(e);
		this.fns[t] && (this.fns[t] = null);
	}
	exists(e) {
		let t = this.getInterceptorIndex(e);
		return !!this.fns[t];
	}
	getInterceptorIndex(e) {
		return typeof e == "number" ? this.fns[e] ? e : -1 : this.fns.indexOf(e);
	}
	update(e, t) {
		let n = this.getInterceptorIndex(e);
		return this.fns[n] ? (this.fns[n] = t, e) : !1;
	}
	use(e) {
		return this.fns.push(e), this.fns.length - 1;
	}
}, wt = () => ({
	error: new Ct(),
	request: new Ct(),
	response: new Ct()
}), Tt = ht({
	allowReserved: !1,
	array: {
		explode: !0,
		style: "form"
	},
	object: {
		explode: !0,
		style: "deepObject"
	}
}), Et = { "Content-Type": "application/json" }, Dt = (e = {}) => ({
	...nt,
	headers: Et,
	parseAs: "auto",
	querySerializer: Tt,
	...e
}), Ot = (e = {}) => {
	let t = bt(Dt(), e), n = () => ({ ...t }), r = (e) => (t = bt(t, e), n()), i = wt(), a = async (e) => {
		let n = {
			...t,
			...e,
			fetch: e.fetch ?? t.fetch ?? globalThis.fetch,
			headers: St(t.headers, e.headers),
			serializedBody: void 0
		};
		return n.security && await vt({
			...n,
			security: n.security
		}), n.requestValidator && await n.requestValidator(n), n.body !== void 0 && n.bodySerializer && (n.serializedBody = n.bodySerializer(n.body)), (n.body === void 0 || n.serializedBody === "") && n.headers.delete("Content-Type"), {
			opts: n,
			url: yt(n)
		};
	}, o = async (e) => {
		let { opts: t, url: n } = await a(e), r = {
			redirect: "follow",
			...t,
			body: pt(t)
		}, o = new Request(n, r);
		for (let e of i.request.fns) e && (o = await e(o, t));
		let s = t.fetch, c;
		try {
			c = await s(o);
		} catch (e) {
			let n = e;
			for (let r of i.error.fns) r && (n = await r(e, void 0, o, t));
			if (n ||= {}, t.throwOnError) throw n;
			return t.responseStyle === "data" ? void 0 : {
				error: n,
				request: o,
				response: void 0
			};
		}
		for (let e of i.response.fns) e && (c = await e(c, o, t));
		let l = {
			request: o,
			response: c
		};
		if (c.ok) {
			let e = (t.parseAs === "auto" ? gt(c.headers.get("Content-Type")) : t.parseAs) ?? "json";
			if (c.status === 204 || c.headers.get("Content-Length") === "0") {
				let n;
				switch (e) {
					case "arrayBuffer":
					case "blob":
					case "text":
						n = await c[e]();
						break;
					case "formData":
						n = new FormData();
						break;
					case "stream":
						n = c.body;
						break;
					default: n = {};
				}
				return t.responseStyle === "data" ? n : {
					data: n,
					...l
				};
			}
			let n;
			switch (e) {
				case "arrayBuffer":
				case "blob":
				case "formData":
				case "json":
				case "text":
					n = await c[e]();
					break;
				case "stream": return t.responseStyle === "data" ? c.body : {
					data: c.body,
					...l
				};
			}
			return e === "json" && (t.responseValidator && await t.responseValidator(n), t.responseTransformer && (n = await t.responseTransformer(n))), t.responseStyle === "data" ? n : {
				data: n,
				...l
			};
		}
		let u = await c.text(), d;
		try {
			d = JSON.parse(u);
		} catch {}
		let f = d ?? u, p = f;
		for (let e of i.error.fns) e && (p = await e(f, c, o, t));
		if (p ||= {}, t.throwOnError) throw p;
		return t.responseStyle === "data" ? void 0 : {
			error: p,
			...l
		};
	}, s = (e) => (t) => o({
		...t,
		method: e
	}), c = (e) => async (t) => {
		let { opts: n, url: r } = await a(t);
		return rt({
			...n,
			body: n.body,
			headers: n.headers,
			method: e,
			onRequest: async (e, t) => {
				let r = new Request(e, t);
				for (let e of i.request.fns) e && (r = await e(r, n));
				return r;
			},
			url: r
		});
	};
	return {
		buildUrl: yt,
		connect: s("CONNECT"),
		delete: s("DELETE"),
		get: s("GET"),
		getConfig: n,
		head: s("HEAD"),
		interceptors: i,
		options: s("OPTIONS"),
		patch: s("PATCH"),
		post: s("POST"),
		put: s("PUT"),
		request: o,
		setConfig: r,
		sse: {
			connect: c("CONNECT"),
			delete: c("DELETE"),
			get: c("GET"),
			head: c("HEAD"),
			options: c("OPTIONS"),
			patch: c("PATCH"),
			post: c("POST"),
			put: c("PUT"),
			trace: c("TRACE")
		},
		trace: s("TRACE")
	};
}, kt = {
	"2025_01_01_V0": "2025-01-01.v0",
	"2025_11_03_V1": "2025-11-03.v1",
	"2026_02_18_V1": "2026-02-18.v1",
	"2026_03_06_V1": "2026-03-06.v1"
}, At = {
	ANTHROPIC: "ANTHROPIC",
	OPENAI: "OPENAI",
	XAI: "XAI",
	GOOGLE: "GOOGLE",
	HYPERCLOVA: "HYPERCLOVA"
}, jt = class e extends Error {
	code;
	message;
	constructor(e, t, n) {
		super(e), this.name = "ApiError", this.code = t, this.message = n;
	}
	static fromResponse(t, n) {
		let r = Mt(t, n) || n.statusText || `HTTP ${n.status}`;
		return new e(r, n.status, r);
	}
};
function Mt(e, t) {
	if (typeof e == "string") {
		let n = t.headers.get("content-type") ?? "";
		return /^text\/html/i.test(n) ? void 0 : e;
	}
	if (typeof e == "object" && e && "error" in e) return typeof e.error == "string" ? e.error : void 0;
}
var Nt = Object.values(kt).pop();
function Pt(e, t) {
	return async (n, r) => {
		let i = new Request(n, r);
		if (i.headers.has("Authorization")) return e(i);
		i.headers.set("Authorization", `Bearer ${await t.getAccessToken()}`);
		let a = await e(i.clone());
		if (a.status !== 401) return a;
		let o = await t.refreshAccessToken();
		return o ? (await a.body?.cancel(), i.headers.set("Authorization", `Bearer ${o}`), e(i)) : a;
	};
}
function Ft(e) {
	let t = new Headers({ "gt-api-version": e.apiVersion ?? Nt });
	e.apiKey && t.set("Authorization", `Bearer ${e.apiKey}`), e.projectId && t.set("gt-project-id", e.projectId);
	let n = tt({
		fetch: Xe({
			fetch: e.fetch,
			timeoutMs: e.timeoutMs
		}),
		retryPolicy: e.retryPolicy
	}), r = Ot({
		baseUrl: e.baseUrl,
		fetch: e.apiKey || !e.userTokenProvider ? n : Pt(n, e.userTokenProvider),
		headers: t
	});
	return r.interceptors.error.use((e, t, n, r) => r.throwOnError && t ? jt.fromResponse(e, t) : e), r;
}
// ../../node_modules/.pnpm/@generaltranslation+format@0.1.9/node_modules/@generaltranslation/format/dist/IntlCache-ywLCPDGw.mjs
var It = (e) => `generaltranslation Formatting Error: Invalid cutoff style: ${e}.`, Lt = "DEFAULT_TERMINATOR_KEY", Rt = {
	ellipsis: {
		fr: {
			terminator: "…",
			separator: " "
		},
		zh: {
			terminator: "……",
			separator: void 0
		},
		ja: {
			terminator: "……",
			separator: void 0
		},
		[Lt]: {
			terminator: "…",
			separator: void 0
		}
	},
	none: { [Lt]: {
		terminator: void 0,
		separator: void 0
	} }
}, zt = class e {
	static resolveLocale(e) {
		try {
			let t = e ? Array.isArray(e) ? e.map(String) : [String(e)] : ["en"], [n] = Intl.getCanonicalLocales(t);
			return n ?? "en";
		} catch {
			return "en";
		}
	}
	constructor(t, n = {}) {
		this.locale = e.resolveLocale(t);
		let r = n.style ?? "ellipsis";
		if (!Rt[r]) throw Error(It(r));
		let i = n.maxChars === void 0 ? void 0 : Rt[r][new Intl.Locale(this.locale).language] || Rt[r].DEFAULT_TERMINATOR_KEY, a = n.terminator ?? i?.terminator, o = a == null ? void 0 : n.separator ?? i?.separator;
		this.additionLength = (a?.length ?? 0) + (o?.length ?? 0), n.maxChars !== void 0 && Math.abs(n.maxChars) < this.additionLength && (a = void 0, o = void 0), this.options = {
			maxChars: n.maxChars,
			style: n.maxChars === void 0 ? void 0 : r,
			terminator: a,
			separator: o
		};
	}
	format(e) {
		return this.formatToParts(e).join("");
	}
	formatToParts(e) {
		let { maxChars: t, terminator: n, separator: r } = this.options, i = t === void 0 || Math.abs(t) >= e.length ? t : t >= 0 ? Math.max(0, t - this.additionLength) : Math.min(0, t + this.additionLength), a = i !== void 0 && i > -1 ? e.slice(0, i) : e.slice(i);
		return t == null || i == null || i === 0 || n == null || e.length <= Math.abs(t) ? [a] : i > 0 ? r == null ? [a, n] : [
			a,
			r,
			n
		] : r == null ? [n, a] : [
			n,
			r,
			a
		];
	}
	resolvedOptions() {
		return this.options;
	}
}, Bt = {
	Collator: Intl.Collator,
	DateTimeFormat: Intl.DateTimeFormat,
	DisplayNames: Intl.DisplayNames,
	ListFormat: Intl.ListFormat,
	Locale: Intl.Locale,
	NumberFormat: Intl.NumberFormat,
	PluralRules: Intl.PluralRules,
	RelativeTimeFormat: Intl.RelativeTimeFormat,
	Segmenter: Intl.Segmenter,
	CutoffFormat: zt
}, Vt = new class {
	constructor() {
		this.cache = {};
	}
	generateKey(e, t = {}) {
		return `${e ? Array.isArray(e) ? e.map((e) => String(e)).join(",") : String(e) : "undefined"}:${t ? JSON.stringify(t, Object.keys(t).sort()) : "{}"}`;
	}
	get(e, ...t) {
		let [n = "en", r = {}] = t, i = this.generateKey(n, r), a = this.cache[e];
		a === void 0 && (a = {}, this.cache[e] = a);
		let o = a[i];
		return o === void 0 && (o = new Bt[e](...t), a[i] = o), o;
	}
}(), Ht = {
	pl: "placeholder",
	ti: "title",
	alt: "alt",
	arl: "aria-label",
	arb: "aria-labelledby",
	ard: "aria-describedby"
}, Ut = {
	literal: 0,
	argument: 1,
	number: 2,
	date: 3,
	time: 4,
	select: 5,
	plural: 6,
	pound: 7,
	tag: 8
}, Wt = {
	number: 0,
	dateTime: 1
}, Gt = /^\.(?:(0+)(\*)?|(#+)|(0+)(#+))$/, Kt = /^@+(\+|#+)?[rs]?$/, qt = /^(?:(?:\+|#+)[rs]?|[rs])$/, Jt = /(\*)(0+)|(#+)(0+)|(0+)/g, Yt = /[\t-\r \x85\u200E\u200F\u2028\u2029]+/u, Xt = /(?:[Eec]{1,6}|G{1,5}|[Qq]{1,5}|(?:[yYur]+|U{1,5})|[ML]{1,5}|d{1,2}|D{1,3}|F|[abB]{1,5}|[hHkK]{1,2}|w{1,2}|W|m{1,2}|s{1,2}|[zZOvVxX]{1,4})(?=([^']*'[^']*')*[^']*$)/g, Zt = {
	floor: "floor",
	ceiling: "ceil",
	down: "trunc",
	up: "expand",
	"half-even": "halfEven",
	"half-down": "halfTrunc",
	"half-up": "halfExpand"
}, Qt = {
	h: "h12",
	H: "h23",
	K: "h11",
	k: "h24"
};
function $t(e) {
	let t = e.split(Yt).filter(Boolean);
	if (t.length === 0) throw SyntaxError("Number skeleton cannot be empty.");
	return t.map((e) => {
		let [t, ...n] = e.split("/");
		if (n.some((e) => e.length === 0)) throw SyntaxError(`Invalid number skeleton token: ${e}.`);
		return {
			stem: t,
			options: n
		};
	});
}
function en(e) {
	let t = {};
	for (let n of e) {
		if (!n.stem) throw SyntaxError("Number skeleton token stem cannot be empty.");
		let e = n.options[0];
		switch (n.stem) {
			case "percent":
			case "%":
				t.style = "percent";
				continue;
			case "%x100":
				t.style = "percent", t.scale = 100;
				continue;
			case "currency":
				t.style = "currency", t.currency = e;
				continue;
			case "group-off":
			case ",_":
				t.useGrouping = !1;
				continue;
			case "group-auto":
			case "group-min2":
			case "group-on-aligned":
			case ",!": continue;
			case "precision-integer":
			case ".":
				t.maximumFractionDigits = 0;
				continue;
			case "measure-unit":
			case "unit":
				tn(n), t.style = "unit", t.unit = e.replace(/^(.*?)-/, "");
				continue;
			case "compact-short":
			case "K":
				t.notation = "compact", t.compactDisplay = "short";
				continue;
			case "compact-long":
			case "KK":
				t.notation = "compact", t.compactDisplay = "long";
				continue;
			case "scientific":
			case "engineering":
				t.notation = n.stem;
				for (let e of n.options) nn(t, e);
				continue;
			case "notation-simple":
				t.notation = "standard";
				continue;
			case "unit-width-narrow":
				t.currencyDisplay = "narrowSymbol", t.unitDisplay = "narrow";
				continue;
			case "unit-width-short":
				t.currencyDisplay = "code", t.unitDisplay = "short";
				continue;
			case "unit-width-full-name":
				t.currencyDisplay = "name", t.unitDisplay = "long";
				continue;
			case "unit-width-iso-code":
				t.currencyDisplay = "symbol";
				continue;
			case "scale":
				t.scale = parseFloat(e ?? "");
				continue;
			case "integer-width":
				if (tn(n), n.options.length > 1) throw RangeError("integer-width stems only accept a single optional option");
				an(t, e);
				continue;
		}
		if (n.stem.slice(0, 14) === "rounding-mode-") {
			let e = Zt[n.stem.slice(14)];
			typeof e == "string" && (t.roundingMode = e);
		} else if (/^0+$/u.test(n.stem)) t.minimumIntegerDigits = n.stem.length;
		else if (!on(t, n)) {
			if (Kt.test(n.stem)) Object.assign(t, sn(n.stem));
			else {
				if (qt.test(n.stem)) throw SyntaxError("Significant precision must start with @.");
				nn(t, n.stem) || rn(t, n.stem);
			}
		}
	}
	return t;
}
function tn(e) {
	if (!e.options[0]) throw SyntaxError(`${e.stem} requires an option.`);
}
function nn(e, t) {
	switch (t) {
		case "sign-auto": return e.signDisplay = "auto", !0;
		case "sign-accounting":
		case "()": return e.currencySign = "accounting", !0;
		case "sign-always":
		case "+!": return e.signDisplay = "always", !0;
		case "sign-accounting-always":
		case "()!": return e.signDisplay = "always", e.currencySign = "accounting", !0;
		case "sign-except-zero":
		case "+?": return e.signDisplay = "exceptZero", !0;
		case "sign-accounting-except-zero":
		case "()?": return e.signDisplay = "exceptZero", e.currencySign = "accounting", !0;
		case "sign-never":
		case "+_": return e.signDisplay = "never", !0;
		default: return !1;
	}
}
function rn(e, t) {
	if (t[0] !== "E") return !1;
	let n = /^(E{1,2})(\+!|\+\?)?(0+)$/u.exec(t);
	if (!n) throw SyntaxError("Malformed concise eng/scientific notation");
	return e.notation = n[1] === "EE" ? "engineering" : "scientific", n[2] && nn(e, n[2]), e.minimumIntegerDigits = n[3].length, !0;
}
function an(e, t) {
	t.replace(Jt, (t, n, r, i, a, o) => {
		if (n && r) e.minimumIntegerDigits = r.length;
		else if (i && a) throw Error("We currently do not support maximum integer digits");
		else if (o) throw Error("We currently do not support exact integer digits");
		return "";
	});
}
function on(e, t) {
	let n = Gt.exec(t.stem);
	if (!n) return !1;
	if (t.options.length > 1) throw SyntaxError("Fraction precision accepts at most one option.");
	let [, r, i, a, o, s] = n;
	return i === "*" ? e.minimumFractionDigits = r.length : a ? e.maximumFractionDigits = a.length : o && s ? (e.minimumFractionDigits = o.length, e.maximumFractionDigits = o.length + s.length) : (e.minimumFractionDigits = r.length, e.maximumFractionDigits = r.length), t.options[0] === "w" ? e.trailingZeroDisplay = "stripIfInteger" : t.options[0] && Object.assign(e, sn(t.options[0])), !0;
}
function sn(e) {
	let t = {};
	if (e.endsWith("r") && (t.roundingPriority = "morePrecision"), e.endsWith("s") && (t.roundingPriority = "lessPrecision"), qt.test(e)) throw SyntaxError("Significant precision must start with @.");
	if (!Kt.test(e)) return t;
	let n = e.replace(/[rs]$/u, ""), r = n.match(/^@+/u)?.[0] ?? "", i = n.slice(r.length);
	return r && (t.minimumSignificantDigits = r.length), i === "+" || (i[0] === "#" ? t.maximumSignificantDigits = r.length + i.length : r && (t.maximumSignificantDigits = r.length)), t;
}
function cn(e) {
	let t = {};
	for (let [n] of e.matchAll(Xt)) {
		let e = n.length;
		switch (n[0]) {
			case "G":
				t.era = e === 4 ? "long" : e === 5 ? "narrow" : "short";
				break;
			case "y":
				t.year = e === 2 ? "2-digit" : "numeric";
				break;
			case "M":
			case "L":
				t.month = [
					"numeric",
					"2-digit",
					"short",
					"long",
					"narrow"
				][e - 1];
				break;
			case "d":
				t.day = e === 2 ? "2-digit" : "numeric";
				break;
			case "E":
				t.weekday = e === 4 ? "long" : e === 5 ? "narrow" : "short";
				break;
			case "e":
			case "c":
				if (e < 4) throw dn(n, "weekday");
				t.weekday = [
					"short",
					"long",
					"narrow",
					"short"
				][e - 4];
				break;
			case "a":
				t.hour12 = !0;
				break;
			case "h":
			case "H":
			case "K":
			case "k":
				t.hourCycle = Qt[n[0]], t.hour = e === 2 ? "2-digit" : "numeric";
				break;
			case "m":
				t.minute = e === 2 ? "2-digit" : "numeric";
				break;
			case "s":
				t.second = e === 2 ? "2-digit" : "numeric";
				break;
			case "z":
				t.timeZoneName = e < 4 ? "short" : "long";
				break;
			default: throw dn(n, "date/time");
		}
	}
	return t;
}
function ln(e, t) {
	if (!t || !/[jJ]/u.test(e)) return e;
	let n = un(t), r = "";
	for (let t = 0; t < e.length; t += 1) {
		let i = e[t];
		if (i === "j") {
			let a = 0;
			for (; e[t + 1] === i;) a += 1, t += 1;
			let o = 1 + (a & 1), s = n === "H" || n === "k" ? 0 : a < 2 ? 1 : 3 + (a >> 1);
			r = n.repeat(o) + r + "a".repeat(s);
		} else r += i === "J" ? "H" : i;
	}
	return r;
}
function un(e) {
	let t = e;
	switch (t.hourCycle ?? t.hourCycles?.[0] ?? new Intl.DateTimeFormat(e.toString(), { hour: "numeric" }).resolvedOptions().hourCycle) {
		case "h11": return "K";
		case "h12": return "h";
		case "h24": return "k";
		default: return "H";
	}
}
function dn(e, t) {
	return /* @__PURE__ */ RangeError(`Unsupported ${t} skeleton field: ${e}.`);
}
var fn = /^[A-Za-z]$/u, pn = /^[-.0-9_A-Za-z\u00B7\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u037D\u037F-\u1FFF\u200C-\u200D\u203F-\u2040\u2070-\u218F\u2C00-\u2FEF\u3001-\uD7FF\uF900-\uFDCF\uFDF0-\uFFFD\u{10000}-\u{EFFFF}]$/u;
function mn(e) {
	return fn.test(e ?? "");
}
function hn(e) {
	return pn.test(e);
}
var gn = /[\t-\r \x85\u200E\u200F\u2028\u2029]/u, _n = /[\t-\r \x85\xA0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000\x21-\x2F\x3A-\x40\x5B-\x5E\x60\x7B-\x7E\xA1-\xA7\xA9\xAB\xAC\xAE\xB0\xB1\xB6\xBB\xBF\xD7\xF7\u2010-\u2027\u2030-\u203E\u2041-\u2053\u2055-\u205E\u2190-\u245F\u2500-\u2775\u2794-\u2BFF\u2E00-\u2E7F\u3001-\u3003\u3008-\u3020\u3030\uFD3E-\uFD3F\uFE45-\uFE46]/u, vn = class {
	constructor(e, t) {
		this.message = e, this.options = t, this.index = 0;
	}
	parse() {
		return this.parseMessage(!1, !1, !1);
	}
	parseMessage(e, t, n) {
		let r = [];
		for (; !this.atEnd();) {
			let i = this.current();
			if (i === "{") r.push(this.parseArgument(n));
			else if (i === "}" && e) break;
			else if (i === "#" && t) {
				let e = this.index;
				this.index += 1, r.push(this.withLocation({ type: Ut.pound }, e, this.index));
			} else if (i === "<" && !this.options.ignoreTag && this.peek() === "/") {
				if (n) break;
				this.fail("UNMATCHED_CLOSING_TAG");
			} else i === "<" && !this.options.ignoreTag && mn(this.peek()) ? r.push(this.parseTag(t)) : r.push(this.parseLiteral(e, t));
		}
		return r;
	}
	parseLiteral(e, t) {
		let n = this.index, r = "";
		for (; !this.atEnd();) {
			let n = this.tryParseQuote(t);
			if (n !== null) {
				r += n;
				continue;
			}
			let i = this.current();
			if (i === "{" || i === "}" && e || i === "#" && t || i === "<" && !this.options.ignoreTag && (mn(this.peek()) || this.peek() === "/")) break;
			r += i, this.index += i.length;
		}
		return this.withLocation({
			type: Ut.literal,
			value: r
		}, n, this.index);
	}
	tryParseQuote(e) {
		if (this.current() !== "'") return null;
		let t = this.peek();
		if (t === "'") return this.index += 2, "'";
		if (!"{}<>".includes(t) && (t !== "#" || !e)) return null;
		this.index += 1;
		let n = "";
		for (; !this.atEnd();) {
			let e = this.current();
			if (e === "'") {
				if (this.peek() === "'") {
					n += "'", this.index += 2;
					continue;
				}
				this.index += 1;
				break;
			}
			n += e, this.index += e.length;
		}
		return n;
	}
	parseTag(e) {
		let t = this.index;
		this.index += 1;
		let n = this.readTagName();
		if (this.skipSpace(), this.consume("/>")) return this.withLocation({
			type: Ut.literal,
			value: `<${n}/>`
		}, t, this.index);
		this.consume(">") || this.fail("INVALID_TAG", t);
		let r = this.parseMessage(!0, e, !0), i = this.index;
		this.consume("</") || this.fail("UNCLOSED_TAG", t);
		let a = this.index;
		return mn(this.current()) || this.failAt("INVALID_TAG", i, this.index), this.readTagName() !== n && this.fail("UNMATCHED_CLOSING_TAG", a), this.skipSpace(), this.consume(">") || this.failAt("INVALID_TAG", i, this.index), this.withLocation({
			type: Ut.tag,
			value: n,
			children: r
		}, t, this.index);
	}
	readTagName() {
		let e = this.index;
		for (mn(this.current()) || this.fail("INVALID_TAG", e), this.index += 1; !this.atEnd() && hn(this.current());) this.index += this.current().length;
		return this.message.slice(e, this.index);
	}
	parseArgument(e) {
		let t = this.index;
		this.index += 1, this.skipSpace(), this.atEnd() && this.fail("EXPECT_ARGUMENT_CLOSING_BRACE", t), this.current() === "}" && (this.index += 1, this.fail("EMPTY_ARGUMENT", t));
		let n = this.readIdentifier();
		if (n || this.fail("MALFORMED_ARGUMENT", t), this.skipSpace(), this.consume("}")) return this.withLocation({
			type: Ut.argument,
			value: n
		}, t, this.index);
		this.atEnd() && this.fail("EXPECT_ARGUMENT_CLOSING_BRACE", t), this.consume(",") || this.fail("MALFORMED_ARGUMENT", t), this.skipSpace(), this.atEnd() && this.fail("EXPECT_ARGUMENT_CLOSING_BRACE", t);
		let r = this.index, i = this.readIdentifier(), a = this.index;
		switch (i || this.fail("EXPECT_ARGUMENT_TYPE", r), i) {
			case "number":
			case "date":
			case "time": return this.parseSimpleArgument(t, n, i);
			case "plural":
			case "selectordinal":
			case "select": return this.parseChoiceArgument(t, n, i, a, e);
			default: this.fail("INVALID_ARGUMENT_TYPE", r);
		}
	}
	parseSimpleArgument(e, t, n) {
		this.skipSpace();
		let r = null, i, a = 0, o = 0;
		if (this.consume(",") && (this.skipSpace(), a = this.index, i = this.readSimpleStyle().replace(/\s+$/u, ""), i || this.fail("EXPECT_ARGUMENT_STYLE"), o = this.index), this.consume("}") || this.fail("EXPECT_ARGUMENT_CLOSING_BRACE", e), i) {
			if (i.slice(0, 2) === "::") {
				let t = i.slice(2).replace(/^\s+/u, ""), s = this.location(a, o);
				if (n === "number") {
					let e;
					try {
						e = $t(t);
					} catch {
						this.failAt("INVALID_NUMBER_SKELETON", a, o);
					}
					r = {
						type: Wt.number,
						tokens: e,
						...s ? { location: s } : {},
						parsedOptions: this.options.shouldParseSkeletons ? en(e) : {}
					};
				} else {
					t || this.failAt("EXPECT_DATE_TIME_SKELETON", e, this.index);
					let n = ln(t, this.options.locale);
					r = {
						type: Wt.dateTime,
						pattern: n,
						...s ? { location: s } : {},
						parsedOptions: this.options.shouldParseSkeletons ? cn(n) : {}
					};
				}
			} else r = i;
		}
		let s = n === "number" ? Ut.number : n === "date" ? Ut.date : Ut.time;
		return this.withLocation({
			type: s,
			value: t,
			style: r
		}, e, this.index);
	}
	readSimpleStyle() {
		let e = this.index;
		for (; !this.atEnd();) {
			let e = this.current();
			if (e === "'") {
				this.index += 1;
				let e = this.index;
				for (; !this.atEnd() && this.current() !== "'";) this.index += this.current().length;
				this.atEnd() && this.fail("UNCLOSED_QUOTE_IN_ARGUMENT_STYLE", e), this.index += 1;
			} else if (e === "}") break;
			else this.index += e.length;
		}
		return this.message.slice(e, this.index);
	}
	parseChoiceArgument(e, t, n, r, i) {
		this.skipSpace(), this.consume(",") || this.failAt("EXPECT_SELECT_ARGUMENT_OPTIONS", r, r), this.skipSpace();
		let a = 0, o = this.index, s = this.readIdentifier();
		n !== "select" && s === "offset" && (this.consume(":") || this.fail("EXPECT_PLURAL_ARGUMENT_OFFSET_VALUE"), this.skipSpace(), a = Number(this.readIntegerToken("EXPECT_PLURAL_ARGUMENT_OFFSET_VALUE", "INVALID_PLURAL_ARGUMENT_OFFSET_VALUE")), this.skipSpace(), s = this.readIdentifier());
		let c = Object.create(null), l = !1, u = o;
		for (; s || n !== "select" && this.current() === "=";) {
			!s && this.consume("=") && (s = `=${this.readIntegerToken("EXPECT_PLURAL_ARGUMENT_SELECTOR", "INVALID_PLURAL_ARGUMENT_SELECTOR")}`), s in c && this.failAt(n === "select" ? "DUPLICATE_SELECT_ARGUMENT_SELECTOR" : "DUPLICATE_PLURAL_ARGUMENT_SELECTOR", u, this.index), this.skipSpace();
			let e = this.index;
			this.consume("{") || this.fail(n === "select" ? "EXPECT_SELECT_ARGUMENT_SELECTOR_FRAGMENT" : "EXPECT_PLURAL_ARGUMENT_SELECTOR_FRAGMENT");
			let t = this.parseMessage(!0, n !== "select", i);
			this.consume("}") || this.fail("EXPECT_ARGUMENT_CLOSING_BRACE", e);
			let r = this.location(e, this.index);
			c[s] = {
				value: t,
				...r ? { location: r } : {}
			}, l = !0, this.skipSpace(), u = this.index, s = this.readIdentifier();
		}
		return l || this.fail(n === "select" ? "EXPECT_SELECT_ARGUMENT_SELECTOR" : "EXPECT_PLURAL_ARGUMENT_SELECTOR"), this.options.requiresOtherClause && !("other" in c) && this.fail("MISSING_OTHER_CLAUSE", u), this.consume("}") || this.fail("EXPECT_ARGUMENT_CLOSING_BRACE", e), Object.setPrototypeOf(c, Object.prototype), n === "select" ? this.withLocation({
			type: Ut.select,
			value: t,
			options: c
		}, e, this.index) : this.withLocation({
			type: Ut.plural,
			value: t,
			options: c,
			offset: a,
			pluralType: n === "plural" ? "cardinal" : "ordinal"
		}, e, this.index);
	}
	readIntegerToken(e, t) {
		let n = this.index;
		(this.current() === "+" || this.current() === "-") && (this.index += 1);
		let r = this.index;
		for (; /\d/u.test(this.current());) this.index += 1;
		r === this.index && this.fail(e, n);
		let i = this.message.slice(n, this.index);
		return Math.abs(Number(i)) > 9007199254740991 && this.fail(t, n), i;
	}
	readIdentifier() {
		let e = this.index;
		for (; !this.atEnd() && !_n.test(this.current());) this.index += this.current().length;
		return this.message.slice(e, this.index);
	}
	skipSpace() {
		for (; !this.atEnd() && gn.test(this.current());) this.index += this.current().length;
	}
	consume(e) {
		return this.message.slice(this.index, this.index + e.length) === e && (this.index += e.length, !0);
	}
	current() {
		return bn(this.message, this.index);
	}
	peek() {
		let e = this.current();
		return bn(this.message, this.index + e.length);
	}
	atEnd() {
		return this.index >= this.message.length;
	}
	withLocation(e, t, n) {
		let r = this.location(t, n);
		return r ? {
			...e,
			location: r
		} : e;
	}
	location(e, t) {
		if (this.options.captureLocation) return {
			start: this.position(e),
			end: this.position(t)
		};
	}
	position(e) {
		let t = this.positions ??= yn(this.message);
		return {
			offset: e,
			line: t[0][e],
			column: t[1][e]
		};
	}
	fail(e, t = this.index) {
		return this.failAt(e, t, Math.max(t, this.index));
	}
	failAt(e, t, n) {
		let r = SyntaxError(e);
		throw r.location = {
			start: this.position(t),
			end: this.position(n)
		}, r.originalMessage = this.message, r;
	}
};
function yn(e) {
	let t = new Uint32Array(e.length + 1), n = new Uint32Array(e.length + 1), r = 0, i = 1, a = 1;
	for (; r < e.length;) {
		let o = bn(e, r);
		t[r] = i, n[r] = a, o.length === 2 && (t[r + 1] = i, n[r + 1] = a + 1), r += o.length, o === "\n" ? (i += 1, a = 1) : a += 1;
	}
	return t[r] = i, n[r] = a, [t, n];
}
function bn(e, t) {
	if (t >= e.length) return "\0";
	let n = e.charCodeAt(t);
	if (n < 55296 || n > 56319 || t + 1 >= e.length) return e.charAt(t);
	let r = e.charCodeAt(t + 1);
	return r >= 56320 && r <= 57343 ? e.slice(t, t + 2) : e.charAt(t);
}
function xn(e, t = {}) {
	return new vn(e, {
		shouldParseSkeletons: !0,
		requiresOtherClause: !0,
		...t
	}).parse();
}
var Sn = {
	integer: { maximumFractionDigits: 0 },
	currency: { style: "currency" },
	percent: { style: "percent" }
}, Cn = {
	short: {
		month: "numeric",
		day: "numeric",
		year: "2-digit"
	},
	medium: {
		month: "short",
		day: "numeric",
		year: "numeric"
	},
	long: {
		month: "long",
		day: "numeric",
		year: "numeric"
	},
	full: {
		weekday: "long",
		month: "long",
		day: "numeric",
		year: "numeric"
	}
}, wn = {
	hour: "numeric",
	minute: "numeric",
	second: "numeric",
	timeZoneName: "short"
}, Tn = {
	short: {
		hour: "numeric",
		minute: "numeric"
	},
	medium: {
		hour: "numeric",
		minute: "numeric",
		second: "numeric"
	},
	long: wn,
	full: wn
};
function En(e, t = "en", n = {}) {
	let r = Dn(xn(e, { locale: Rn(t) }), {
		message: e,
		locales: t,
		variables: n
	});
	return r.length === 1 ? r[0] : r.length ? r : "";
}
function Dn(e, t, n) {
	let r = [], i = (e) => {
		let t = r[r.length - 1];
		typeof t == "string" && typeof e == "string" ? r[r.length - 1] = t + e : r.push(e);
	};
	for (let r of e) switch (r.type) {
		case Ut.literal:
			i(r.value);
			break;
		case Ut.pound:
			n !== void 0 && i(An(t).format(n));
			break;
		case Ut.argument: {
			let e = On(t.variables, r.value);
			i(typeof e == "string" || typeof e == "number" ? String(e) : e || "");
			break;
		}
		case Ut.number: {
			let e = On(t.variables, r.value), { scale: n, ...a } = typeof r.style == "string" ? Sn[r.style] ?? {} : r.style?.type === Wt.number ? r.style.parsedOptions : {}, o = kn(e, n);
			i(An(t, a).format(o));
			break;
		}
		case Ut.date:
		case Ut.time: {
			let e = On(t.variables, r.value), n = r.type === Ut.date ? Cn : Tn;
			i(jn(t, typeof r.style == "string" ? n[r.style] : r.style?.type === Wt.dateTime ? r.style.parsedOptions : r.type === Ut.time ? Tn.medium : void 0).format(e));
			break;
		}
		case Ut.select: {
			let e = String(On(t.variables, r.value)), n = In(r.options, e) ?? r.options.other;
			if (!n) throw Ln(r.value, e, r.options);
			Dn(n.value, t).forEach(i);
			break;
		}
		case Ut.plural: {
			let e = On(t.variables, r.value), n = `=${String(e)}`, a = In(r.options, n), o = typeof e == "bigint" ? e : Number(e), s = typeof o == "bigint" ? o - BigInt(r.offset) : o - r.offset;
			if (!a && Fn(r.options)) {
				let e = Mn(t, r.pluralType ?? "cardinal").select(Pn(s));
				a = In(r.options, e);
			}
			if (a ??= r.options.other, !a) throw Ln(r.value, e, r.options);
			Dn(a.value, t, s).forEach(i);
			break;
		}
		case Ut.tag: {
			let e = On(t.variables, r.value);
			if (typeof e != "function") throw TypeError(`The ICU tag variable "${r.value}" must be a function.`);
			let a = e(Dn(r.children, t, n));
			Array.isArray(a) ? a.forEach(i) : i(a);
			break;
		}
	}
	return r;
}
function On(e, t) {
	if (!(t in e)) throw Error(`The ICU message variable "${t}" was not provided.`);
	return e[t];
}
function kn(e, t) {
	if (!t) return e;
	if (typeof e == "bigint") {
		if (!Number.isInteger(t)) throw RangeError(`Cannot apply fractional scale ${t} to a bigint value.`);
		return e * BigInt(t);
	}
	return Number(e) * t;
}
function An(e, t = {}) {
	return Nn(e.numberFormats ??= /* @__PURE__ */ new Map(), JSON.stringify(t), () => new Intl.NumberFormat(e.locales, t));
}
function jn(e, t) {
	return Nn(e.dateTimeFormats ??= /* @__PURE__ */ new Map(), t ? JSON.stringify(t) : "", () => new Intl.DateTimeFormat(e.locales, t));
}
function Mn(e, t) {
	if (typeof Intl.PluralRules != "function") {
		let t = /* @__PURE__ */ Error("Intl.PluralRules is not available in this environment.\nTry polyfilling it using \"@formatjs/intl-pluralrules\"\n");
		throw t.code = "MISSING_INTL_API", t.originalMessage = e.message, t;
	}
	return Nn(e.pluralRules ??= /* @__PURE__ */ new Map(), t, () => new Intl.PluralRules(e.locales, { type: t }));
}
function Nn(e, t, n) {
	let r = e.get(t);
	if (r) return r;
	let i = n();
	return e.set(t, i), i;
}
function Pn(e) {
	let t = Number(e);
	if (typeof e == "bigint" && Math.abs(t) > 9007199254740991) throw RangeError(`Cannot select a plural category for bigint ${e} outside the safe integer range.`);
	return t;
}
function Fn(e) {
	return Object.keys(e).some((e) => e !== "other" && e[0] !== "=");
}
function In(e, t) {
	return Object.prototype.hasOwnProperty.call(e, t) ? e[t] : void 0;
}
function Ln(e, t, n) {
	return /* @__PURE__ */ RangeError(`The ICU variable "${e}" value ${JSON.stringify(String(t))} did not match any of: ${Object.keys(n).join(", ")}.`);
}
function Rn(e) {
	if (Intl.Locale === void 0) return;
	let t = Intl.NumberFormat.supportedLocalesOf(e)[0], n = typeof e == "string" ? e : e[0];
	return new Intl.Locale(t ?? n);
}
function zn(e) {
	return Bn(e, !1, !1);
}
function Bn(e, t, n) {
	return e.map((r, i) => {
		switch (r.type) {
			case Ut.literal: return Un(r, t, i > 0, i < e.length - 1 || n);
			case Ut.argument: return `{${r.value}}`;
			case Ut.date:
			case Ut.time:
			case Ut.number: return Gn(r);
			case Ut.select: return `{${r.value},select,${qn(r.options, !1)}}`;
			case Ut.plural: {
				let e = r.pluralType === "cardinal" ? "plural" : "selectordinal", t = r.offset ? `offset:${r.offset} ` : "";
				return `{${r.value},${e},${t}${qn(r.options, !0)}}`;
			}
			case Ut.pound: return "#";
			case Ut.tag: return `<${r.value}>${Bn(r.children, t, !0)}</${r.value}>`;
		}
	}).join("");
}
function Vn(e, t, n, r, i) {
	let a = "", o = 0;
	for (; o < e.length;) {
		if (e[o] !== "'") {
			a += e[o], o += 1;
			continue;
		}
		let s = o;
		for (; e[o] === "'";) o += 1;
		let c = o - s, l = e[o], u = "{}<>".includes(l) || t && l === "#", d = s === 0 && n || o === e.length && i || u, f = s === 0 && r;
		a += c === 1 && !d && !f ? "'" : "'".repeat(d ? c * 2 : c === 1 && f ? 2 : c * 2 - 1);
	}
	return a;
}
function Hn(e, t, n, r) {
	let i = [];
	function a(t, n) {
		let r = i[i.length - 1];
		r && (t === r[1] || /^'+$/u.test(e.slice(r[1], t))) ? r[1] = n : i.push([t, n]);
	}
	for (let n = 0; n < e.length; n += 1) {
		let r = e[n];
		if (r === "{") {
			let t = Math.max(e.lastIndexOf("{"), e.lastIndexOf("}"), n) + 1;
			a(n, t), n = t - 1;
		} else if (r === "}") a(n, n + 1);
		else if (r === "<" && (e[n + 1] === "/" || mn(e[n + 1]))) {
			let t = e.indexOf(">", n + 1), r = t === -1 ? e.length : t + 1;
			a(n, r), n = r - 1;
		} else t && r === "#" && a(n, n + 1);
	}
	let o = "", s = 0;
	for (let [r, a] of i) o += Vn(e.slice(s, r), t, s !== 0, s === 0 && n, !0), o += `'${e.slice(r, a).replace(/'/g, "''")}'`, s = a;
	return o += Vn(e.slice(s), t, s !== 0, s === 0 && n, r), o;
}
function Un({ value: e }, t, n, r) {
	return Wn(e) ? e : Hn(e, t, n, r);
}
function Wn(e) {
	if (e[0] !== "<" || e.slice(-2) !== "/>") return !1;
	let t = e.slice(1, -2);
	if (!mn(t[0])) return !1;
	for (let e of t.slice(1)) if (!hn(e)) return !1;
	return !0;
}
function Gn(e) {
	let t = e.type === Ut.number ? "number" : e.type === Ut.date ? "date" : "time";
	return `{${e.value}, ${t}${e.style ? `, ${Kn(e.style)}` : ""}}`;
}
function Kn(e) {
	return typeof e == "string" ? e : e.type === Wt.dateTime ? `::${e.pattern}` : `::${e.tokens.map(({ stem: e, options: t }) => e + t.map((e) => `/${e}`).join("")).join(" ")}`;
}
function qn(e, t) {
	return Object.entries(e).map(([e, n]) => `${e}{${Bn(n.value, t, !0)}}`).join(" ");
}
// ../../node_modules/.pnpm/@generaltranslation+format@0.1.9/node_modules/@generaltranslation/format/dist/index.mjs
function Jn(e, t = "en", n = {}) {
	return En(e, t, n)?.toString() ?? "";
}
function Yn({ value: e, locales: t = ["en"], options: n = {} }) {
	return Vt.get("NumberFormat", t, {
		numberingSystem: "latn",
		...n
	}).format(e);
}
function Xn({ value: e, locales: t = ["en"], options: n = {} }) {
	return Vt.get("DateTimeFormat", t, {
		calendar: "gregory",
		numberingSystem: "latn",
		...n
	}).format(e);
}
function Zn({ value: e, locales: t = ["en"], currency: n = "USD", options: r = {} }) {
	return Vt.get("NumberFormat", t, {
		style: "currency",
		currency: n,
		numberingSystem: "latn",
		...r
	}).format(e);
}
function Qn({ value: e, locales: t = ["en"], options: n = {} }) {
	return Vt.get("ListFormat", t, {
		type: "conjunction",
		style: "long",
		...n
	}).format(e.map(String));
}
function $n({ value: e, locales: t = ["en"], options: n = {} }) {
	let r = Vt.get("ListFormat", t, {
		type: "conjunction",
		style: "long",
		...n
	}).formatToParts(e.map(() => "1")), i = 0;
	return r.map((t) => t.type === "element" ? e[i++] : t.value);
}
function er(e, t) {
	let n = t.getTime(), r = e.getTime() - n, i = Math.abs(r), a = r < 0 ? -1 : 1, o = Math.floor(i / 1e3), s = Math.floor(i / 6e4), c = Math.floor(i / 36e5), l = Math.floor(i / 864e5), u = Math.floor(i / 6048e5), d = Math.floor(i / 2592e6), f = Math.floor(i / 31536e6);
	return o < 60 ? {
		value: a * o,
		unit: "second"
	} : s < 60 ? {
		value: a * s,
		unit: "minute"
	} : c < 24 ? {
		value: a * c,
		unit: "hour"
	} : l < 7 ? {
		value: a * l,
		unit: "day"
	} : l < 28 || d < 1 ? {
		value: a * u,
		unit: "week"
	} : d < 12 || f < 1 ? {
		value: a * d,
		unit: "month"
	} : {
		value: a * f,
		unit: "year"
	};
}
function tr({ value: e, unit: t, locales: n = ["en"], options: r = {} }) {
	return Vt.get("RelativeTimeFormat", n, {
		style: "long",
		numeric: "auto",
		...r
	}).format(e, t);
}
function nr(e) {
	try {
		return Vt.get("Locale", e).language;
	} catch {
		return;
	}
}
function rr(...e) {
	try {
		let t = e.flat().map((e) => Vt.get("Locale", e).language);
		return t.every((e) => e === t[0]);
	} catch (e) {
		return console.error(e), !1;
	}
}
function ir(e) {
	return typeof e == "object" && !!e;
}
var ar = (e, t, n) => {
	let r = e?.[t];
	if (r) return typeof r == "string" ? n === "name" ? r : void 0 : r[n];
}, or = (e, t) => {
	let n = e?.[t];
	return ir(n) && typeof n.code == "string" ? n.code : void 0;
}, sr = /* @__PURE__ */ new Set([
	"Cham",
	"Jamo",
	"Kawi",
	"Lisu",
	"Toto",
	"Thai"
]), cr = (e) => e >= "qaa" && e <= "qtz", lr = (e, t) => {
	e = or(t, e) || e;
	try {
		let t = Vt.get("Locale", e), { language: n, region: r, script: i } = t, a = 1 + Number(!!r) + Number(!!i);
		return !(e.split("-").length !== a && t.toString().split("-").length !== a || Vt.get("DisplayNames", ["en"], { type: "language" }).of(n) === n && !cr(n) || r && Vt.get("DisplayNames", ["en"], { type: "region" }).of(r) === r || i && Vt.get("DisplayNames", ["en"], { type: "script" }).of(i) === i && !sr.has(i));
	} catch {
		return !1;
	}
}, ur = (e) => {
	try {
		return Intl.getCanonicalLocales(e)[0];
	} catch {
		return e;
	}
};
function dr(e, t) {
	let n = !0, r = /* @__PURE__ */ new Set(), i = /* @__PURE__ */ new Map();
	for (let a of e) {
		if (!lr(a, t)) {
			n = !1;
			continue;
		}
		let e = nr(a);
		if (e === void 0) continue;
		r.add(e);
		let o = i.get(e);
		o === void 0 && (o = /* @__PURE__ */ new Set(), i.set(e, o)), o.add(ur(a));
	}
	return {
		allValid: n,
		languages: r,
		byLanguage: i
	};
}
function fr(...e) {
	try {
		let t = e.flat().map((e) => Vt.get("Locale", ur(e))), [n] = t, r = new Set(t.map(({ region: e }) => e).filter(Boolean)), i = new Set(t.map(({ script: e }) => e).filter(Boolean));
		return t.every(({ language: e }) => e === n?.language) && r.size <= 1 && i.size <= 1;
	} catch (e) {
		return console.error(e), !1;
	}
}
function pr(e, t, n, r) {
	if (n && !n.allValid || !lr(e, r) || !lr(t, r) || fr(e, t)) return !1;
	if (!n) return !0;
	let i = nr(t);
	return i !== void 0 && n.languages.has(i);
}
function mr(e, t, n, r) {
	return pr(e, t, n ? dr(n, r) : void 0, r);
}
function hr(e) {
	try {
		let t = Vt.get("Locale", e), n = t.language, r = t.region || "", i = t.script || "";
		if (!r || !i) {
			let e = t.maximize();
			r ||= e.region || "", i ||= e.script || "";
		}
		return {
			languageCode: n,
			regionCode: r,
			scriptCode: i,
			minimizedCode: t.minimize().toString()
		};
	} catch {
		let t = lr(e) ? ur(e) : e, n = t.split("-");
		return {
			languageCode: n[0] || t,
			regionCode: n.length > 2 ? n[2] : n[1] || "",
			scriptCode: n[3] || "",
			minimizedCode: t
		};
	}
}
function gr(e, t) {
	if (t.has(e)) return e;
	let { languageCode: n, regionCode: r, scriptCode: i, minimizedCode: a } = hr(e), o = `${n}-${r}`;
	if (t.has(o)) return o;
	let s = `${n}-${i}`;
	if (t.has(s)) return s;
	if (t.has(a)) return a;
}
function _r(e, t, n) {
	let r = Array.isArray(e) ? e : [e];
	for (let e of r) {
		if (!lr(e, n)) continue;
		let r = ur(e), i = nr(r);
		if (i === void 0) continue;
		let a = t.byLanguage.get(i);
		if (a === void 0) continue;
		let o = gr(r, a) || gr(i, a);
		if (o) return o;
	}
}
function vr(e, t) {
	let n = or(t, e);
	return n && lr(n) ? n : e;
}
function yr(e, t) {
	let n = e;
	e = vr(e, t);
	try {
		let r = ur(e), i = Vt.get("Locale", r), { language: a, region: o } = i;
		if (t) for (let i of [
			n,
			e,
			r,
			a
		]) {
			let e = ar(t, i, "emoji");
			if (e) return e;
		}
		let s = o && Or(o);
		if (s) return s;
		let c = i.maximize();
		return Cr[c.language] || Dr(c.region || "");
	} catch {
		return Sr;
	}
}
var br = "🌍", xr = "🌏", Sr = br, Cr = {
	ca: br,
	eu: br,
	ku: br,
	bo: xr,
	ug: xr,
	gd: "🏴󠁧󠁢󠁳󠁣󠁴󠁿",
	cy: "🏴󠁧󠁢󠁷󠁬󠁳󠁿",
	gv: "🇮🇲",
	grc: "🏺"
}, wr = {
	EU: "🇪🇺",
	419: "🌎"
}, Tr = /* @__PURE__ */ new Set(/* @__PURE__ */ "AF.AX.AL.DZ.AS.AD.AO.AI.AQ.AG.AR.AM.AW.AU.AT.AZ.BS.BH.BD.BB.BY.BE.BZ.BJ.BM.BT.BO.BQ.BA.BW.BV.BR.IO.BN.BG.BF.BI.CV.KH.CM.CA.KY.CF.TD.CL.CN.CX.CC.CO.KM.CD.CG.CK.CR.CI.HR.CU.CW.CY.CZ.DK.DJ.DM.DO.EC.EG.SV.GQ.ER.EE.SZ.ET.FK.FO.FJ.FI.FR.GF.PF.TF.GA.GM.GE.DE.GH.GI.GR.GL.GD.GP.GU.GT.GG.GN.GW.GY.HT.HM.VA.HN.HK.HU.IS.IN.ID.IR.IQ.IE.IM.IL.IT.JM.JP.JE.JO.KZ.KE.KI.KP.KR.KW.KG.LA.LV.LB.LS.LR.LY.LI.LT.LU.MO.MG.MW.MY.MV.ML.MT.MH.MQ.MR.MU.YT.MX.FM.MD.MC.MN.ME.MS.MA.MZ.MM.NA.NR.NP.NL.NC.NZ.NI.NE.NG.NU.NF.MK.MP.NO.OM.PK.PW.PS.PA.PG.PY.PE.PH.PN.PL.PT.PR.QA.RE.RO.RU.RW.BL.SH.KN.LC.MF.PM.VC.WS.SM.ST.SA.SN.RS.SC.SL.SG.SX.SK.SI.SB.SO.ZA.GS.SS.ES.LK.SD.SR.SJ.SE.CH.SY.TW.TJ.TZ.TH.TL.TG.TK.TO.TT.TN.TR.TM.TC.TV.UG.UA.AE.GB.US.UM.UY.UZ.VU.VE.VN.VG.VI.WF.EH.YE.ZM.ZW".split(".")), Er = 127397;
function Dr(e) {
	return Or(e) || "🌍";
}
function Or(e) {
	let t = e.toUpperCase(), n = wr[t];
	if (n) return n;
	if (Tr.has(t)) return String.fromCodePoint(t.charCodeAt(0) + Er, t.charCodeAt(1) + Er);
}
function kr(e, t) {
	if (!t) return;
	let n = {};
	for (let r of e) {
		let e = t[r];
		e && (typeof e == "string" ? n.name ||= e : n = {
			...e,
			...n
		});
	}
	return n;
}
function Ar(e, t = "en", n) {
	let r = e;
	e = vr(e, n), t ||= "en";
	try {
		let i = ur(e), a = Vt.get("Locale", e), o = a.language, s = kr([
			r,
			e,
			i,
			o
		], n), c = a.region, l = a.maximize(), u = l.toString(), d = a.region || s?.regionCode || l.region || "", f = a.script || s?.scriptCode || l.script || "", p = a.minimize().toString(), m = [
			t,
			e,
			"en"
		], h = [
			e,
			t,
			"en"
		], g = Vt.get("DisplayNames", m, { type: "language" }), _ = Vt.get("DisplayNames", h, { type: "language" }), v = s?.name, y = s?.nativeName || s?.name, b = v || g.of(e) || e, x = y || _.of(e) || e, S = s?.maximizedName || v || g.of(u) || e, C = s?.nativeMaximizedName || y || _.of(u) || e, w = s?.minimizedName || v || g.of(p) || e, T = s?.nativeMinimizedName || y || _.of(p) || e, E = s?.languageName || v || g.of(o) || e, D = s?.nativeLanguageName || y || _.of(o) || e, O = s?.nameWithRegionCode || (c ? `${E} (${c})` : b), k = s?.nativeNameWithRegionCode || (c ? `${D} (${c})` : x) || O, ee = Vt.get("DisplayNames", m, { type: "region" }), A = Vt.get("DisplayNames", h, { type: "region" }), j = s?.regionName || (d ? ee.of(d) : "") || "", M = s?.nativeRegionName || (d ? A.of(d) : "") || "", te = Vt.get("DisplayNames", m, { type: "script" }), N = Vt.get("DisplayNames", h, { type: "script" });
		return {
			code: i,
			name: b,
			nativeName: x,
			maximizedCode: u,
			maximizedName: S,
			nativeMaximizedName: C,
			minimizedCode: p,
			minimizedName: w,
			nativeMinimizedName: T,
			languageCode: o,
			languageName: E,
			nativeLanguageName: D,
			nameWithRegionCode: O,
			nativeNameWithRegionCode: k,
			regionCode: d,
			regionName: j,
			nativeRegionName: M,
			scriptCode: f,
			scriptName: s?.scriptName || (f ? te.of(f) : "") || "",
			nativeScriptName: s?.nativeScriptName || (f ? N.of(f) : "") || "",
			emoji: s?.emoji || yr(i, n)
		};
	} catch {
		let t = lr(e) ? ur(e) : e, r = t.split("-"), i = r[0] || t, a = r.length > 2 ? r[2] : r[1] || "", o = r[3] || "", s = kr([t, i], n);
		t = s?.code || t;
		let c = s?.name || t, l = s?.nativeName || c, u = s?.maximizedCode || t, d = s?.maximizedName || c, f = s?.nativeMaximizedName || l, p = s?.minimizedCode || t, m = s?.minimizedName || c, h = s?.nativeMinimizedName || l;
		i = s?.languageCode || i;
		let g = s?.languageName || c, _ = s?.nativeLanguageName || l;
		a = s?.regionCode || a;
		let v = s?.regionName || "", y = s?.nativeRegionName || "";
		o = s?.scriptCode || o;
		let b = s?.scriptName || "", x = s?.nativeScriptName || "", S = s?.nameWithRegionCode || (v ? `${g} (${v})` : c), C = s?.nativeNameWithRegionCode || (y ? `${_} (${y})` : l), w = s?.emoji || "🌍";
		return {
			code: t,
			name: c,
			nativeName: l,
			maximizedCode: u,
			maximizedName: d,
			nativeMaximizedName: f,
			minimizedCode: p,
			minimizedName: m,
			nativeMinimizedName: h,
			languageCode: i,
			languageName: g,
			nativeLanguageName: _,
			nameWithRegionCode: S,
			nativeNameWithRegionCode: C,
			regionCode: a,
			regionName: v,
			nativeRegionName: y,
			scriptCode: o,
			scriptName: b,
			nativeScriptName: x,
			emoji: w
		};
	}
}
function jr(e, t = "en", n) {
	let r = e;
	e = vr(e, n), t ||= "en";
	try {
		let i = ur(e);
		if (n) for (let t of [
			r,
			e,
			i,
			Vt.get("Locale", i).language
		]) {
			let e = ar(n, t, "name");
			if (e) return e;
		}
		return Vt.get("DisplayNames", [
			t,
			i,
			"en"
		], { type: "language" }).of(i) || "";
	} catch {
		return "";
	}
}
function Mr(e) {
	try {
		let t = Fr(Vt.get("Locale", e));
		if (t) return t;
	} catch {}
	let { scriptCode: t, languageCode: n } = Ar(e);
	return t ? Nr.has(t.toLowerCase()) ? "rtl" : "ltr" : n && Pr.has(n.toLowerCase()) ? "rtl" : "ltr";
}
var Nr = /* @__PURE__ */ new Set([
	"arab",
	"adlm",
	"hebr",
	"nkoo",
	"rohg",
	"samr",
	"syrc",
	"thaa",
	"yezi"
]), Pr = /* @__PURE__ */ new Set([
	"ar",
	"arc",
	"ckb",
	"dv",
	"fa",
	"he",
	"iw",
	"ku",
	"lrc",
	"nqo",
	"ps",
	"pnb",
	"sd",
	"syr",
	"ug",
	"ur",
	"yi"
]);
function Fr(e) {
	let t = "textInfo" in e && typeof e.textInfo == "object" && e.textInfo !== null && "direction" in e.textInfo ? e.textInfo.direction : void 0;
	return t === "rtl" || t === "ltr" ? t : void 0;
}
function Ir(e, t) {
	try {
		let { language: n, region: r, script: i } = Vt.get("Locale", ur(e)), { language: a, region: o, script: s } = Vt.get("Locale", ur(t));
		return !(n !== a || r && r !== o || i && i !== s);
	} catch (e) {
		return console.error(e), !1;
	}
}
function Lr(e, t) {
	return t ? Object.keys(t).find((n) => or(t, n) === e) ?? e : e;
}
var Rr = class {
	getResolutionScope() {
		if (this.resolutionScope && this.isResolutionScopeCurrent(this.resolutionScope)) return this.resolutionScope;
		let e = this.buildResolutionScope(this.locales);
		return Object.defineProperty(this, "resolutionScope", {
			configurable: !0,
			value: e,
			writable: !0
		}), e;
	}
	isResolutionScopeCurrent(e) {
		if (e.approvedLocalePairs.length !== this.locales.length) return !1;
		for (let t = 0; t < this.locales.length; t++) {
			let n = this.locales[t], r = e.approvedLocalePairs[t];
			if (r.locale !== n || r.canonicalLocale !== this.resolveCanonicalLocale(n) || e.canonicalMappingCodes[t] !== or(this.customMapping, r.canonicalLocale)) return !1;
		}
		return !0;
	}
	buildResolutionScope(e) {
		let t = e.map((e) => {
			let t = this.resolveCanonicalLocale(e);
			return {
				locale: e,
				canonicalLocale: t,
				standardizedLocale: ur(t)
			};
		}), n = dr(t.map(({ canonicalLocale: e }) => e), this.customMapping), r = new Set(Array.from(n.byLanguage.values()).flatMap((e) => Array.from(e)));
		return {
			configuredLocales: new Set(t.filter(({ standardizedLocale: e }) => r.has(e)).map(({ locale: e }) => e)),
			approvedLocalePairs: t,
			canonicalMappingCodes: t.map(({ canonicalLocale: e }) => or(this.customMapping, e)),
			approved: n
		};
	}
	constructor({ defaultLocale: e = "en", locales: t = [], customMapping: n } = {}) {
		this.defaultLocale = e, this.locales = t, this.customMapping = n;
	}
	getFormattingLocales(e, t) {
		return (t === void 0 ? [
			e,
			this.defaultLocale,
			"en"
		] : Array.isArray(t) ? t : [t]).filter((e) => !!e).map((e) => this.resolveCanonicalLocale(e));
	}
	formatNum(e, t, n = {}) {
		let { locales: r, ...i } = n;
		return Yn({
			value: e,
			locales: this.getFormattingLocales(t, r),
			options: i
		});
	}
	formatDateTime(e, t, n = {}) {
		let { locales: r, ...i } = n;
		return Xn({
			value: e,
			locales: this.getFormattingLocales(t, r),
			options: i
		});
	}
	formatCurrency(e, t, n, r = {}) {
		let { locales: i, ...a } = r;
		return Zn({
			value: e,
			currency: t,
			locales: this.getFormattingLocales(n, i),
			options: a
		});
	}
	formatRelativeTime(e, t, n, r = {}) {
		let { locales: i, ...a } = r;
		return tr({
			value: e,
			unit: t,
			locales: this.getFormattingLocales(n, i),
			options: a
		});
	}
	formatRelativeTimeFromDate(e, t, n = {}) {
		let { locales: r, baseDate: i, ...a } = n, { value: o, unit: s } = er(e, i ?? /* @__PURE__ */ new Date());
		return tr({
			value: o,
			unit: s,
			locales: this.getFormattingLocales(t, r),
			options: a
		});
	}
	formatCutoff(e, t, n = {}) {
		let { locales: r, ...i } = n;
		return Vt.get("CutoffFormat", this.getFormattingLocales(t, r), i).format(e);
	}
	formatMessage(e, t, n = {}) {
		let { locales: r, variables: i, dataFormat: a } = n;
		return a === "STRING" ? e : Jn(e, this.getFormattingLocales(t, r), i);
	}
	formatList(e, t, n = {}) {
		let { locales: r, ...i } = n;
		return Qn({
			value: e,
			locales: this.getFormattingLocales(t, r),
			options: i
		});
	}
	formatListToParts(e, t, n = {}) {
		let { locales: r, ...i } = n;
		return $n({
			value: e,
			locales: this.getFormattingLocales(t, r),
			options: i
		});
	}
	getLocaleName(e) {
		return jr(e, this.defaultLocale, this.customMapping);
	}
	getLocaleEmoji(e) {
		return yr(e, this.customMapping);
	}
	getLocaleProperties(e) {
		return Ar(e, this.defaultLocale, this.customMapping);
	}
	requiresTranslation(e, t = this.defaultLocale, n = this.locales.length ? this.locales : void 0) {
		let r = n ? n === this.locales ? this.getResolutionScope().approved : dr(n.map((e) => this.resolveCanonicalLocale(e)), this.customMapping) : void 0;
		return pr(this.resolveCanonicalLocale(t), this.resolveCanonicalLocale(e), r, this.customMapping);
	}
	determineLocale(e, t = this.locales) {
		let { configuredLocales: n, approvedLocalePairs: r, approved: i } = t === this.locales ? this.getResolutionScope() : this.buildResolutionScope(t);
		for (let t of Array.isArray(e) ? e : [e]) {
			if (n.has(t)) return t;
			let e = _r(this.resolveCanonicalLocale(t), i, this.customMapping);
			if (e) return (r.find(({ canonicalLocale: t }) => t === e) ?? r.find(({ standardizedLocale: t }) => t === e))?.locale ?? this.resolveAliasLocale(e);
		}
	}
	getLocaleDirection(e) {
		return Mr(this.resolveCanonicalLocale(e));
	}
	isValidLocale(e) {
		return lr(e, this.customMapping);
	}
	resolveCanonicalLocale(e) {
		return vr(e, this.customMapping);
	}
	resolveAliasLocale(e) {
		return Lr(e, this.customMapping);
	}
	standardizeLocale(e) {
		return ur(e);
	}
	isSameDialect(...e) {
		return fr(...e.map((e) => Array.isArray(e) ? e.map((e) => this.resolveCanonicalLocale(e)) : this.resolveCanonicalLocale(e)));
	}
	isSameLanguage(...e) {
		return rr(...e.map((e) => Array.isArray(e) ? e.map((e) => this.resolveCanonicalLocale(e)) : this.resolveCanonicalLocale(e)));
	}
	isSupersetLocale(e, t) {
		return Ir(this.resolveCanonicalLocale(e), this.resolveCanonicalLocale(t));
	}
};
function zr(e, t = "en", n) {
	t ||= "en";
	let r = e, i = Sr;
	try {
		r = Vt.get("DisplayNames", [t, "en"], { type: "region" }).of(e) || e, i = Dr(e);
	} catch {}
	return {
		code: e,
		name: r,
		emoji: i,
		...n?.[e]
	};
}
function Br(e, t) {
	let { locales: n, ...r } = t ?? {};
	return Vt.get("CutoffFormat", n, r).format(e);
}
function Vr(e, t) {
	return t?.dataFormat === "STRING" ? e : Jn(e, t?.locales, t?.variables);
}
function Hr(e, t) {
	return lr(e, t);
}
function Ur(e, t) {
	return vr(e, t);
}
function Wr(e) {
	return ur(e);
}
function Gr(e, t, n, r) {
	return mr(e, t, n, r);
}
function Kr(e, t) {
	return Lr(e, t);
}
// ../../node_modules/.pnpm/generaltranslation@9.5.9/node_modules/generaltranslation/dist/runtimeTranslate-CRWJMYly.mjs
var qr = 6e4, Jr = "https://cdn.gtx.dev", Yr = "GT", Xr = (e) => F({
	source: Yr,
	severity: "Error",
	whatHappened: `Translation request timed out after ${e}ms`,
	fix: "Try again, or increase the request timeout if the source content is large"
}), Zr = (e) => F({
	source: Yr,
	severity: "Error",
	whatHappened: `Cannot call \`${e}\` without a specified locale`,
	fix: `Pass a locale to \`${e}\` or specify targetLocale in the GT constructor`
}), Qr = (e) => F({
	source: Yr,
	severity: "Error",
	whatHappened: `Cannot call \`${e}\` without a specified locale`,
	fix: `Pass a locale to \`${e}\` or specify sourceLocale in the GT constructor`
}), $r = (e) => F({
	source: Yr,
	severity: "Error",
	whatHappened: `Cannot call \`${e}\` without a specified project ID`,
	fix: `Pass a project ID to \`${e}\` or specify projectId in the GT constructor`
}), ei = (e) => F({
	source: Yr,
	severity: "Error",
	whatHappened: `Cannot call \`${e}\` without a specified API key`,
	fix: `Pass an API key to \`${e}\` or specify apiKey in the GT constructor`
}), ti = (e) => F({
	source: Yr,
	severity: "Error",
	whatHappened: `Locale "${e}" is not valid`,
	fix: "Use a valid BCP 47 locale code or add a custom mapping"
}), ni = (e) => F({
	source: Yr,
	severity: "Error",
	whatHappened: `These locales are not valid: ${e.join(", ")}`,
	fix: "Use valid BCP 47 locale codes or add custom mappings"
}), ri = {
	debug: 0,
	info: 1,
	warn: 2,
	error: 3,
	off: 4
}, ii = {
	debug: "\x1B[36m",
	info: "\x1B[32m",
	warn: "\x1B[33m",
	error: "\x1B[31m",
	off: ""
}, ai = "\x1B[0m";
function oi() {
	if (typeof process < "u" && process.env?._GT_LOG_LEVEL) {
		let e = process.env._GT_LOG_LEVEL.toLowerCase();
		if (e in ri) return e;
	}
	return "warn";
}
var si = class {
	constructor(e) {
		this.config = e;
	}
	handle(e) {
		let t = [];
		this.config.includeTimestamp && t.push(`[${e.timestamp.toISOString()}]`);
		let n = ii[e.level], r = `[${e.level.toUpperCase()}]`;
		t.push(`${n}${r}${ai}`), this.config.prefix && t.push(`[${this.config.prefix}]`), this.config.includeContext && e.context && t.push(`[${e.context}]`), t.push(e.message), e.metadata && Object.keys(e.metadata).length > 0 && t.push(`\n  Metadata: ${JSON.stringify(e.metadata, null, 2)}`);
		let i = t.join(" ");
		switch (e.level) {
			case "debug":
				console.debug(i);
				break;
			case "info":
				console.info(i);
				break;
			case "warn":
				console.warn(i);
				break;
			case "error": console.error(i);
		}
	}
}, ci = class {
	constructor(e = {}) {
		this.config = {
			level: oi(),
			includeTimestamp: !0,
			includeContext: !0,
			enableConsole: !0,
			handlers: [],
			...e
		}, this.handlers = [...this.config.handlers || []], this.config.enableConsole && this.handlers.push(new si(this.config));
	}
	addHandler(e) {
		this.handlers.push(e);
	}
	removeHandler(e) {
		let t = this.handlers.indexOf(e);
		t > -1 && this.handlers.splice(t, 1);
	}
	configure(e) {
		this.config = {
			...this.config,
			...e
		};
	}
	shouldLog(e) {
		return ri[e] >= ri[this.config.level];
	}
	log(e, t, n, r) {
		if (!this.shouldLog(e)) return;
		let i = {
			level: e,
			message: t,
			timestamp: /* @__PURE__ */ new Date(),
			context: n,
			metadata: r
		};
		this.handlers.forEach((e) => {
			try {
				e.handle(i);
			} catch (e) {
				console.error("Error in log handler:", e);
			}
		});
	}
	debug(e, t, n) {
		this.log("debug", e, t, n);
	}
	info(e, t, n) {
		this.log("info", e, t, n);
	}
	warn(e, t, n) {
		this.log("warn", e, t, n);
	}
	error(e, t, n) {
		this.log("error", e, t, n);
	}
	child(e) {
		return new li(this, e);
	}
	getConfig() {
		return { ...this.config };
	}
}, li = class e {
	constructor(e, t) {
		this.logger = e, this.context = t;
	}
	debug(e, t) {
		this.logger.debug(e, this.context, t);
	}
	info(e, t) {
		this.logger.info(e, this.context, t);
	}
	warn(e, t) {
		this.logger.warn(e, this.context, t);
	}
	error(e, t) {
		this.logger.error(e, this.context, t);
	}
	child(t) {
		return new e(this.logger, `${this.context}:${t}`);
	}
}, ui = /* @__PURE__ */ (/* @__PURE__ */ new ci({
	level: oi(),
	includeTimestamp: !0,
	includeContext: !0,
	prefix: "GT"
})).child("GT instance"), di = /* @__PURE__ */ Object.values(At);
function fi(e) {
	return di.includes(e);
}
async function pi(e, t, n = qr, r = globalThis.fetch) {
	let i = new AbortController(), a = [i.signal];
	t.signal && a.push(t.signal), e instanceof Request && a.push(e.signal);
	let o = AbortSignal.any(a), s = !1, c = n === !1 ? null : setTimeout(() => {
		s = !o.aborted, i.abort();
	}, n);
	try {
		return await r(e, {
			...t,
			signal: o
		});
	} catch (e) {
		throw s && n !== !1 && e === i.signal.reason ? Xr(n) : e;
	} finally {
		c && clearTimeout(c);
	}
}
function mi(e) {
	if (e.data !== void 0) return e.data;
	throw e.response ? jt.fromResponse(e.error, e.response) : e.error;
}
function hi(e, t) {
	let n = [];
	if (!t.apiKey && !t.userTokenProvider && n.push(ei(e)), t.projectId || n.push($r(e)), n.length) throw Error(n.join("\n"));
}
function gi(e, t, n, r = {}) {
	typeof t == "string" && (t = { targetLocale: t }), hi(e, n);
	let i = t?.targetLocale || r.targetLocale;
	if (!i) {
		let t = Zr(e);
		throw ui.error(t), Error(t);
	}
	let { customMapping: a, ...o } = n, s = (e) => Wr(Ur(e, a));
	return {
		options: {
			...t,
			targetLocale: s(i),
			sourceLocale: s(t?.sourceLocale || r.sourceLocale || "en")
		},
		config: o
	};
}
async function _i(e, t, n, r) {
	let i = gi("translate", t, n, r);
	return (await Ti([e], i.options, i.config))[0];
}
async function vi(e, t, n, r) {
	let i = gi("translateMany", t, n, r);
	return await Ti(e, i.options, i.config);
}
function yi(e) {
	return typeof e == "object" && !!e && !Array.isArray(e);
}
function bi(e) {
	return !yi(e) || e.t !== void 0 && e.t !== "p" && e.t !== "b" || [
		"pl",
		"ti",
		"alt",
		"arl",
		"arb",
		"ard"
	].some((t) => e[t] !== void 0 && typeof e[t] != "string") ? !1 : e.b === void 0 || yi(e.b) && Object.values(e.b).every(Ci);
}
function xi(e) {
	return yi(e) ? (e.t === void 0 || typeof e.t == "string") && (e.i === void 0 || typeof e.i == "number") && (e.d === void 0 || bi(e.d)) && (e.c === void 0 || Ci(e.c)) : !1;
}
function Si(e) {
	return typeof e == "string" || xi(e);
}
function Ci(e) {
	return e === null || typeof e == "boolean" || Si(e) || Array.isArray(e) && e.every(Si);
}
function wi(e) {
	return e.success ? e.dataFormat === "JSX" && Ci(e.translation) || e.dataFormat !== "JSX" && typeof e.translation == "string" ? {
		success: !0,
		translation: e.translation,
		dataFormat: e.dataFormat,
		locale: e.locale
	} : {
		success: !1,
		error: "Invalid translation returned",
		code: 500
	} : e;
}
async function Ti(e, t, n) {
	let r = Array.isArray(e), i = r ? [] : void 0, a = {}, o = r ? e.map((e) => [void 0, e]) : Object.entries(e);
	for (let [e, t] of o) {
		let { source: n, metadata: r } = typeof t == "string" ? { source: t } : t, o = e ?? r?.hash ?? Ve({
			source: n,
			...r?.context && { context: r.context },
			...r?.maxChars != null && { maxChars: r.maxChars },
			...r?.fileFormat && { fileFormat: r.fileFormat },
			dataFormat: r?.dataFormat ?? "STRING"
		});
		i?.push(o), a[o] = {
			source: n,
			metadata: r
		};
	}
	if (t.modelProvider !== void 0 && !fi(t.modelProvider)) throw Error(F({
		source: "generaltranslation",
		severity: "Error",
		whatHappened: "The configured model provider is not supported",
		details: String(t.modelProvider),
		fix: `Use one of: ${di.join(", ")}`
	}));
	let s = Ft({
		apiKey: n.apiKey,
		apiVersion: n.apiVersion,
		userTokenProvider: n.userTokenProvider,
		baseUrl: n.baseUrl || "https://api.gtx.dev",
		fetch: (e, t) => pi(e, t ?? {}, n.timeoutMs, n.fetch),
		projectId: n.projectId,
		retryPolicy: "none",
		timeoutMs: !1
	}), c = mi(await We({
		body: {
			requests: a,
			targetLocale: t.targetLocale,
			sourceLocale: t.sourceLocale,
			metadata: {
				...t,
				modelProvider: t.modelProvider
			}
		},
		client: s
	})), l = Object.fromEntries(Object.entries(c).map(([e, t]) => [e, wi(t)]));
	return i ? i.map((e) => l[e] ?? {
		success: !1,
		error: "No translation returned",
		code: 500
	}) : l;
}
// ../../node_modules/.pnpm/generaltranslation@9.5.9/node_modules/generaltranslation/dist/derive-BcAOcvDD.mjs
function Ei(e) {
	if (typeof Buffer < "u") return Buffer.from(e, "utf8").toString("base64");
	let t = new TextEncoder().encode(e), n = "";
	for (let e = 0; e < t.length; e++) n += String.fromCharCode(t[e]);
	return btoa(n);
}
function Di(e) {
	if (typeof Buffer < "u") return Buffer.from(e, "base64").toString("utf8");
	let t = atob(e), n = new Uint8Array(t.length);
	for (let e = 0; e < t.length; e++) n[e] = t.charCodeAt(e);
	return new TextDecoder().decode(n);
}
function Oi({ icuString: e, shouldVisit: t, visitor: n, options: { recurseIntoVisited: r = !0, ...i } }) {
	let a = xn(e, i);
	return o(a), a;
	function o(e) {
		e.map(s);
	}
	function s(e) {
		let i = !1;
		t(e) && (n(e), i = !0), (!i || r) && (e.type === Ut.select || e.type === Ut.plural ? Object.values(e.options).map((e) => e.value).map(o) : e.type === Ut.tag && o(e.children));
	}
}
var ki = "_gt_", Ai = RegExp(`^${ki}\\d+$`), ji = RegExp(`^${ki}$`);
function Mi(e) {
	return e.type === Ut.select && Ai.test(e.value) && !!e.options.other && (e.options.other.value.length === 0 || e.options.other.value.length > 0 && e.options.other.value[0]?.type === Ut.literal);
}
function Ni(e) {
	return e.type === Ut.select && ji.test(e.value) && !!e.options.other && (e.options.other.value.length === 0 || e.options.other.value.length > 0 && e.options.other.value[0]?.type === Ut.literal);
}
// ../../node_modules/.pnpm/@generaltranslation+format@0.1.9/node_modules/@generaltranslation/format/dist/internal.mjs
function Pi(e) {
	return Vt.get("PluralRules", e);
}
// ../../node_modules/.pnpm/generaltranslation@9.5.9/node_modules/generaltranslation/dist/internal.mjs
var Fi = [
	"singular",
	"plural",
	"dual",
	"zero",
	"one",
	"two",
	"few",
	"many",
	"other"
];
function Ii(e) {
	return Fi.includes(e);
}
function Li(e, t = Fi, n = ["en"]) {
	let r = Pi(n).select(e), i = Math.abs(e);
	if (i === 0 && t.includes("zero")) return "zero";
	if (i === 1) {
		if (t.includes("singular")) return "singular";
		if (t.includes("one")) return "one";
	}
	if (r === "one" && t.includes("singular")) return "singular";
	if (i === 2) {
		if (t.includes("dual")) return "dual";
		if (t.includes("two")) return "two";
	}
	return r === "two" && t.includes("dual") ? "dual" : t.includes(r) ? r : t.includes("plural") ? "plural" : t.includes("other") ? "other" : "";
}
var Ri = {
	variable: "v",
	number: "n",
	datetime: "d",
	currency: "c",
	relativetime: "rt"
};
function zi(e) {
	return Ri[e];
}
function Bi(e) {
	if (!e.includes("_gt_")) return e;
	let t = [];
	function n(e) {
		t.push({
			start: e.location?.start.offset ?? 0,
			end: e.location?.end.offset ?? 0,
			otherStart: e.options.other.location?.start.offset ?? 0,
			otherEnd: e.options.other.location?.end.offset ?? 0
		});
	}
	Oi({
		icuString: e,
		shouldVisit: Ni,
		visitor: n,
		options: {
			recurseIntoVisited: !1,
			captureLocation: !0
		}
	});
	let r = [], i = 0;
	for (let n = 0; n < t.length; n++) {
		let { start: a, end: o, otherStart: s, otherEnd: c } = t[n];
		r.push(e.slice(i, a)), r.push(e.slice(a, a + ki.length + 1)), r.push(String(n + 1)), r.push(e.slice(a + ki.length + 1, s)), r.push("{}"), r.push(e.slice(c, o)), i = o;
	}
	return r.push(e.slice(i, e.length)), r.join("");
}
function Vi(e) {
	if (!e.includes("_gt_")) return {};
	let t = 1, n = {};
	function r(e) {
		n[e.value + t] = e.options.other.value.length ? e.options.other.value[0]?.value : "", t += 1;
	}
	return Oi({
		icuString: e,
		shouldVisit: Ni,
		visitor: r,
		options: { recurseIntoVisited: !1 }
	}), n;
}
var Hi = RegExp(`${ki}\\d+`);
function Ui(e) {
	if (!Hi.test(e)) return e;
	function t(e) {
		e.type = Ut.argument, Reflect.deleteProperty(e, "options");
	}
	return zn(Oi({
		icuString: e,
		shouldVisit: Mi,
		visitor: t,
		options: { recurseIntoVisited: !1 }
	}));
}
// ../../node_modules/.pnpm/generaltranslation@9.5.9/node_modules/generaltranslation/dist/runtime.mjs
var Wi = class {
	get localeConfig() {
		return this._localeConfig;
	}
	constructor(e = {}) {
		typeof process < "u" && (this.apiKey ||= process.env?.GT_API_KEY, this.devApiKey ||= process.env?.GT_DEV_API_KEY, this.projectId ||= process.env?.GT_PROJECT_ID), this.setConfig(e);
	}
	setConfig({ apiKey: e, devApiKey: t, sourceLocale: n, targetLocale: r, locales: i, projectId: a, customMapping: o, baseUrl: s, userTokenProvider: c }) {
		let l = o ?? this.customMapping;
		if (e && (this.apiKey = e), t && (this.devApiKey = t), a && (this.projectId = a), c && (this.userTokenProvider = c), n && (this.sourceLocale = n, !Hr(this.sourceLocale, l))) throw Error(ti(this.sourceLocale));
		if (r && (this.targetLocale = r, !Hr(this.targetLocale, l))) throw Error(ti(this.targetLocale));
		if (i) {
			let e = [], t = [];
			if (i.forEach((n) => {
				Hr(n, l) ? e.push(n) : t.push(n);
			}), t.length > 0) throw Error(ni(t));
			this.locales = e;
		}
		s && (this.baseUrl = s), o && (this.customMapping = o, this.reverseCustomMapping = Object.fromEntries(Object.entries(o).filter(([, e]) => e && typeof e == "object" && "code" in e).map(([e, t]) => [t.code, e]))), this._localeConfig = new Rr({
			defaultLocale: this.sourceLocale,
			locales: this.locales ?? [],
			customMapping: this.customMapping
		});
	}
	resolveServiceLocale(e) {
		return this.standardizeLocale(this.resolveCanonicalLocale(e));
	}
	resolveServiceResponseLocale(e) {
		let t = this.standardizeLocale(e);
		return [
			...this.locales ?? [],
			this.sourceLocale,
			this.targetLocale,
			...Object.keys(this.customMapping ?? {})
		].find((e) => e && this.resolveServiceLocale(e) === t) ?? e;
	}
	_getTranslationConfig() {
		return {
			baseUrl: this.baseUrl,
			apiKey: this.apiKey || this.devApiKey,
			projectId: this.projectId || "",
			userTokenProvider: this.userTokenProvider
		};
	}
	async translate(e, t, n) {
		return _i(e, t, {
			...this._getTranslationConfig(),
			customMapping: this.customMapping,
			timeoutMs: n || void 0
		}, this);
	}
	async translateMany(e, t, n) {
		return vi(e, t, {
			...this._getTranslationConfig(),
			customMapping: this.customMapping,
			timeoutMs: n || void 0
		}, this);
	}
	formatCutoff(e, t) {
		return this.localeConfig.formatCutoff(e, this.targetLocale, t);
	}
	formatMessage(e, t) {
		return this.localeConfig.formatMessage(e, this.targetLocale, t);
	}
	formatNum(e, t) {
		return this.localeConfig.formatNum(e, this.targetLocale, t);
	}
	formatDateTime(e, t) {
		return this.localeConfig.formatDateTime(e, this.targetLocale, t);
	}
	formatCurrency(e, t, n) {
		return this.localeConfig.formatCurrency(e, t, this.targetLocale, n);
	}
	formatList(e, t) {
		return this.localeConfig.formatList(e, this.targetLocale, t);
	}
	formatListToParts(e, t) {
		return this.localeConfig.formatListToParts(e, this.targetLocale, t);
	}
	formatRelativeTime(e, t, n) {
		return this.localeConfig.formatRelativeTime(e, t, this.targetLocale, n);
	}
	formatRelativeTimeFromDate(e, t) {
		return this.localeConfig.formatRelativeTimeFromDate(e, this.targetLocale, t);
	}
	getLocaleName(e = this.targetLocale) {
		if (!e) throw Error(Zr("getLocaleName"));
		return this.localeConfig.getLocaleName(e);
	}
	getLocaleEmoji(e = this.targetLocale) {
		if (!e) throw Error(Zr("getLocaleEmoji"));
		return this.localeConfig.getLocaleEmoji(e);
	}
	getLocaleProperties(e = this.targetLocale) {
		if (!e) throw Error(Zr("getLocaleProperties"));
		return this.localeConfig.getLocaleProperties(e);
	}
	getRegionProperties(e = this.getLocaleProperties().regionCode, t) {
		if (!t) {
			if (this.customMapping && !this.customRegionMapping) {
				let e = {};
				for (let [t, n] of Object.entries(this.customMapping)) if (n && typeof n == "object" && n.regionCode && !e[n.regionCode]) {
					let { regionName: r, emoji: i } = n;
					e[n.regionCode] = {
						locale: t,
						...r && { name: r },
						...i && { emoji: i }
					};
				}
				this.customRegionMapping = e;
			}
			t = this.customRegionMapping;
		}
		return zr(e, this.targetLocale, t);
	}
	requiresTranslation(e = this.sourceLocale, t = this.targetLocale, n = this.locales, r = this.customMapping) {
		if (!e) throw Error(Qr("requiresTranslation"));
		if (!t) throw Error(Zr("requiresTranslation"));
		return r === this.customMapping ? this.localeConfig.requiresTranslation(t, e, n) : Gr(e, t, n, r);
	}
	determineLocale(e, t = this.locales || [], n = this.customMapping) {
		return n === this.customMapping ? this.localeConfig.determineLocale(e, t ?? []) : new Rr({ customMapping: n }).determineLocale(e, t ?? []);
	}
	getLocaleDirection(e = this.targetLocale) {
		if (!e) throw Error(Zr("getLocaleDirection"));
		return this.localeConfig.getLocaleDirection(e);
	}
	isValidLocale(e = this.targetLocale, t = this.customMapping) {
		if (!e) throw Error(Zr("isValidLocale"));
		return t === this.customMapping ? this.localeConfig.isValidLocale(e) : Hr(e, t);
	}
	resolveCanonicalLocale(e = this.targetLocale, t = this.customMapping) {
		if (!e) throw Error(Zr("resolveCanonicalLocale"));
		return t === this.customMapping ? this.localeConfig.resolveCanonicalLocale(e) : Ur(e, t);
	}
	resolveAliasLocale(e, t = this.customMapping) {
		if (!e) throw Error(Zr("resolveAliasLocale"));
		return t === this.customMapping ? this.localeConfig.resolveAliasLocale(e) : Kr(e, t);
	}
	standardizeLocale(e = this.targetLocale) {
		if (!e) throw Error(Zr("standardizeLocale"));
		return this.localeConfig.standardizeLocale(e);
	}
	isSameDialect(...e) {
		return this.localeConfig.isSameDialect(...e);
	}
	isSameLanguage(...e) {
		return this.localeConfig.isSameLanguage(...e);
	}
	isSupersetLocale(e, t) {
		return this.localeConfig.isSupersetLocale(e, t);
	}
}, Gi = "DEBUG";
function Ki() {
	let e = Ji();
	return e === void 0 ? Yi(() => void 0) : e;
}
function qi(e) {
	return e?.toUpperCase() === Gi;
}
function Ji() {
	if (typeof process == "object") return process.env?._GENERALTRANSLATION_LOG_LEVEL;
}
function Yi(e) {
	try {
		return e();
	} catch {
		return;
	}
}
function Xi(e) {
	let t = globalThis;
	return t.__generaltranslation ??= {}, t.__generaltranslation[e] ??= {}, t.__generaltranslation[e];
}
function Zi(e) {
	return globalThis.__generaltranslation?.[e];
}
function Qi({ namespace: e, key: t, source: n, notInitialized: r }) {
	function i() {
		let n = Xi(e)[t];
		if (n == null) {
			let e = r();
			throw typeof e == "string" ? Error(e) : e;
		}
		return n;
	}
	function a(r) {
		let i = Xi(e);
		i[t] !== void 0 && i[t] !== r ? $i() && console.warn(F({
			source: n,
			severity: "Warning",
			whatHappened: `Global ${t} singleton instance was already initialized`
		})) : i[t] = r;
	}
	function o() {
		return Xi(e)[t] != null;
	}
	return {
		get: i,
		set: a,
		isInitialized: o
	};
}
function $i() {
	let e = Zi("i18n")?.i18nConfig;
	return ea(e) ? e.isDebugLoggingEnabled() : qi(Ki());
}
function ea(e) {
	return typeof e == "object" && !!e && typeof e.isDebugLoggingEnabled == "function";
}
var ta = Qi({
	namespace: "i18n",
	key: "i18nCache",
	source: "gt-i18n",
	notInitialized: () => F({
		source: "gt-i18n",
		severity: "Error",
		whatHappened: "Cannot read I18nCache before it has been initialized",
		why: "the internal I18nCache singleton is unavailable",
		fix: "Initialize GT before accessing I18nCache (call initializeGT() from your GT framework package)."
	})
});
function na() {
	return ta.get();
}
function ra(e) {
	ta.set(e);
}
function ia(e) {
	return e.loadTranslations ? "custom" : (e.cacheUrl === void 0 || e.cacheUrl === "https://cdn.gtx.dev") && e.projectId ? "gt-remote" : e.cacheUrl ? "remote" : "disabled";
}
function aa(e) {
	let t = e.runtimeUrl === void 0 || e.runtimeUrl === "https://api.gtx.dev";
	return t && e.projectId && (e.devApiKey || e.apiKey) ? "gt" : e.runtimeUrl && !t ? "custom" : "disabled";
}
function oa() {
	let e = sa(() => "production");
	return e ? e === "development" ? "development" : "production" : sa(() => !1) === !0 ? "development" : "production";
}
function sa(e) {
	try {
		return e();
	} catch {
		return;
	}
}
var ca = {
	warn(e) {
		console.warn(e);
	},
	error(e) {
		console.error(e);
	},
	info(e) {
		console.info(e);
	},
	debug(e) {
		console.debug(e);
	}
};
function la(e, t) {
	if (!t) return;
	let n = ua(e), r = da(e), i = [...n, ...r];
	if (i.forEach((e) => {
		ca.error(`I18nConfig: ${fa(e)}`);
	}), i.length > 0) throw Error(F({
		source: "gt-i18n",
		severity: "Error",
		whatHappened: "Invalid I18nConfig locale configuration",
		details: i.map((e) => `Invalid locale: ${e}`),
		fix: "Use valid BCP 47 locale codes or add custom mappings."
	}));
}
function ua({ defaultLocale: e, locales: t, customMapping: n }) {
	let r = /* @__PURE__ */ new Set([...e ? [e] : [], ...t || []]);
	return Array.from(r).filter((e) => !Hr(e, n));
}
function da({ customMapping: e }) {
	return Object.values(e || {}).flatMap((e) => {
		let t = typeof e == "string" ? e : e.code;
		return t && !Hr(t) ? [t] : [];
	});
}
function fa(e) {
	return F({
		whatHappened: `Locale "${e}" is not valid`,
		fix: "Use a valid BCP 47 locale code or add a custom mapping"
	});
}
var pa = class extends Rr {
	constructor(e = {}) {
		let t = _a(e);
		super(ma(e, t)), this.runtimeConfig = {
			projectId: e.projectId,
			devApiKey: e.devApiKey,
			apiKey: e.apiKey,
			runtimeUrl: e.runtimeUrl,
			_disableDevHotReload: e._disableDevHotReload,
			_tagIds: e._tagIds
		}, this.gtServicesEnabled = t, this.logLevel = Ki();
	}
	getDefaultLocale() {
		return this.defaultLocale;
	}
	getLocales() {
		return this.locales;
	}
	getCustomMapping() {
		return this.customMapping || {};
	}
	getProjectId() {
		return this.runtimeConfig.projectId;
	}
	getGTClass(e) {
		return this.getGTClassClean(e ? this.resolveLocale(e) : void 0);
	}
	determineLocale(e, t = this.locales) {
		if (!(e == null || Array.isArray(e) && e.length === 0)) return super.determineLocale(e, t);
	}
	determineSupportedLocale(e, t) {
		return this.determineSupportedLocaleWithConfig(e, this.getLocaleConfig(t));
	}
	resolveSupportedLocale(e, t) {
		let n = this.getLocaleConfig(t);
		return this.determineSupportedLocaleWithConfig(e, n) || n.defaultLocale;
	}
	resolveLocale(e) {
		let t = this.determineSupportedLocale(e);
		if (!this.isValidLocale(e) || !t) throw Error(`Locale "${e}" is not valid. Use a valid BCP 47 locale code or add a custom mapping.`);
		return t;
	}
	isDevHotReloadEnabled() {
		return !this.runtimeConfig._disableDevHotReload && !!this.runtimeConfig.devApiKey && !!this.runtimeConfig.projectId && this.runtimeConfig.runtimeUrl !== null && this.runtimeConfig.runtimeUrl !== "" && oa() === "development";
	}
	isGTServicesEnabled() {
		return this.gtServicesEnabled;
	}
	isDebugLoggingEnabled() {
		return qi(this.logLevel);
	}
	getGTClassClean(e) {
		return new Wi({
			sourceLocale: this.getDefaultLocale(),
			targetLocale: e,
			locales: this.getLocales(),
			customMapping: this.getCustomMapping(),
			projectId: this.runtimeConfig.projectId,
			baseUrl: this.runtimeConfig.runtimeUrl || void 0,
			apiKey: this.runtimeConfig.apiKey,
			devApiKey: this.runtimeConfig.devApiKey
		});
	}
	getLocaleConfig(e) {
		return !e || !ga(e) ? this : new Rr(ha(e));
	}
	determineSupportedLocaleWithConfig(e, t) {
		if (!(e == null || Array.isArray(e) && e.length === 0)) return t.determineLocale(e);
	}
};
function ma(e, t) {
	let { defaultLocale: n = "en", locales: r = [], customMapping: i } = e;
	return la({
		...e,
		defaultLocale: n,
		locales: r,
		customMapping: i
	}, t), {
		defaultLocale: n,
		locales: Array.from(/* @__PURE__ */ new Set([n, ...r])),
		customMapping: i || {}
	};
}
function ha({ defaultLocale: e = "en", locales: t = [], customMapping: n } = {}) {
	return {
		defaultLocale: e,
		locales: t?.length ? t : [e],
		customMapping: n || {}
	};
}
function ga(e) {
	return e.defaultLocale !== void 0 || e.locales !== void 0 || e.customMapping !== void 0;
}
function _a(e) {
	return ia(e) === "gt-remote" || aa(e) === "gt";
}
var va = Qi({
	namespace: "i18n",
	key: "i18nConfig",
	source: "gt-i18n",
	notInitialized: () => F({
		source: "gt-i18n",
		severity: "Error",
		whatHappened: "Cannot read I18nConfig before it has been initialized",
		why: "the internal I18nConfig singleton is unavailable",
		fix: "Initialize GT before reading locale config (call initializeGT() from your GT framework package)."
	})
}), ya = va.get, ba = va.set, xa = va.isInitialized;
function Sa(e) {
	return Object.fromEntries(Object.entries(e).filter(([e]) => e !== "$id" && e !== "$context" && e !== "$maxChars" && e !== "$hash" && e !== "$_hash" && e !== "$_source" && e !== "$_fallback" && e !== "$format" && e !== "$locale" && e !== "$requiresReview"));
}
var Ca = (e) => `String interpolation failed for message: "${e}".`;
function wa(e, t, n, r) {
	try {
		return xa() ? ya().formatMessage(e, void 0, {
			variables: t,
			locales: n,
			dataFormat: r
		}) : Vr(e, {
			variables: t,
			locales: n,
			dataFormat: r
		});
	} catch {
		return ca.warn(Ca(e)), e;
	}
}
function Ta(e, t) {
	if (!e) return e;
	let n = t.$_fallback, r = Sa(t);
	try {
		let i = Vi(n || "");
		return Br(wa(Object.keys(i).length ? Ui(e) : e, {
			...r,
			...i,
			[ki]: "other"
		}, t.$locale, t.$format), { maxChars: t.$maxChars });
	} catch {
		return ca.warn(Ca(e)), t.$_fallback == null ? Br(e, { maxChars: t.$maxChars }) : Ta(t.$_fallback, {
			...t,
			$_fallback: void 0
		});
	}
}
function Ea(e, t) {
	return Br(e, {
		locales: t.$locale,
		maxChars: t.$maxChars
	});
}
function Da({ source: e, target: t, options: n, sourceLocale: r }) {
	return t == null ? Oa(e, ka(n, r)) : Oa(t, {
		$_fallback: e,
		...n
	});
}
function Oa(e, t) {
	switch (t.$format ?? "STRING") {
		case "ICU": return Ta(e, t);
		case "I18NEXT":
		case "STRING": return Ea(e, t);
		default: return e;
	}
}
function ka(e, t) {
	return t ? {
		...e,
		$locale: t
	} : e;
}
function Aa(e, t, n) {
	return {
		...t,
		$format: t.$format ?? n,
		$locale: e
	};
}
function ja(e) {
	let t = Qi({
		namespace: "i18n",
		key: "conditionStore",
		source: "gt-i18n",
		notInitialized: () => e
	});
	return {
		getConditionStore: t.get,
		setConditionStore: t.set,
		isConditionStoreInitialized: t.isInitialized
	};
}
var { getConditionStore: Ma, setConditionStore: Na } = ja(F({
	source: "gt-i18n",
	severity: "Error",
	whatHappened: "Cannot read the locale before GT has been initialized",
	why: "the internal ConditionStore singleton is unavailable",
	fix: "Initialize GT before calling translation functions (e.g. call initializeGT() from your GT framework package)."
}));
function Pa(e, t) {
	let n = t;
	return n.$_hash == null ? Ve({
		source: t.$format === "ICU" ? Bi(e) : e,
		...n.$context && { context: n.$context },
		...n.$maxChars != null && { maxChars: Math.abs(n.$maxChars) },
		...n.$requiresReview === !0 && { requiresReview: !0 },
		dataFormat: t.$format
	}) : n.$_hash;
}
// ../../node_modules/.pnpm/gt-i18n@1.0.40/node_modules/gt-i18n/dist/isEncodedTranslationOptions-CmlRuckr.mjs
function Fa(e) {
	if (e.lastIndexOf(":") === -1) return null;
	let t = e.slice(e.lastIndexOf(":") + 1);
	try {
		return JSON.parse(Di(t));
	} catch {
		return null;
	}
}
function Ia(e) {
	return typeof e.$_hash == "string" && typeof e.$_source == "string";
}
// ../../node_modules/.pnpm/gt-i18n@1.0.40/node_modules/gt-i18n/dist/request-BmknfARt.mjs
function La(e, t) {
	let n = `${t}=`, r = e?.split(";").map((e) => e.trim()).find((e) => e.startsWith(n));
	if (!r) return;
	let i = r.slice(n.length);
	try {
		return decodeURIComponent(i);
	} catch {
		return i;
	}
}
// ../../node_modules/.pnpm/gt-i18n@1.0.40/node_modules/gt-i18n/dist/internal.mjs
function Ra(e) {
	let t = e ? e.split(".") : [];
	for (let n of t) za(n, e);
	return t;
}
function za(e, t) {
	if (e === "__proto__" || e === "constructor" || e === "prototype") throw Error(`Dictionary path "${t}" contains an unsafe segment`);
}
function Ba(e) {
	return typeof e == "object" && !!e && !Array.isArray(e);
}
function Va(e) {
	return e === void 0 || typeof e == "string" ? e : structuredClone(e);
}
function Ha(e, t) {
	let n = e;
	for (let e of Ra(t)) {
		if (!Ba(n)) return;
		n = n[e];
	}
	return n;
}
function Ua(e, t, n) {
	let r = Ra(t);
	if (Ba(n) && Za(n, t), r.length === 0) {
		Ba(n) && Xa(e, n);
		return;
	}
	let i = e;
	for (let e of r.slice(0, -1)) {
		let t = i[e];
		Ba(t) || (i[e] = {}), i = i[e];
	}
	let a = r[r.length - 1];
	i[a] = n;
}
function Wa(e) {
	if (qa(e)) return {
		entry: Array.isArray(e) ? e[0] : e,
		options: Array.isArray(e) ? e[1] ?? {} : {}
	};
}
function Ga(e) {
	return Object.keys(e.options).length === 0 ? e.entry : [e.entry, e.options];
}
function Ka(e) {
	let { $format: t, ...n } = e;
	return {
		...n,
		$format: Ya(t) ? t : "ICU"
	};
}
function qa(e) {
	return typeof e == "string" ? !0 : !Array.isArray(e) || typeof e[0] != "string" ? !1 : e.length === 1 || e.length === 2 && Ja(e[1]);
}
function Ja(e) {
	if (typeof e != "object" || !e || Array.isArray(e)) return !1;
	let t = e;
	return (t.$context === void 0 || typeof t.$context == "string") && (t.$format === void 0 || Ya(t.$format)) && (t.$maxChars === void 0 || typeof t.$maxChars == "number");
}
function Ya(e) {
	return e === "ICU" || e === "I18NEXT" || e === "STRING";
}
function Xa(e, t) {
	for (let t of Object.keys(e)) delete e[t];
	for (let n of Object.keys(t)) e[n] = t[n];
}
function Za(e, t = "") {
	for (let [n, r] of Object.entries(e)) {
		let e = t ? `${t}.${n}` : n;
		za(n, e), Ba(r) && Za(r, e);
	}
}
function Qa(e, t, n = {}) {
	return (r) => (i) => e.translateMany(i, {
		...n,
		targetLocale: r
	}, t);
}
function $a(e) {
	let t = eo(e);
	return async (n) => {
		n = Wr(Ur(n, e.customMapping));
		let r = t.replace("[locale]", n), i = await fetch(r);
		if (!i.ok) throw Error(`Failed to load translations from ${r}`);
		return await i.json();
	};
}
function eo(e) {
	let { cacheUrl: t = Jr, projectId: n, _versionId: r, _branchId: i } = e, a = r ? `/${r}` : "", o = i ? `?branchId=${i}` : "";
	return `${t}/${n}/[locale]` + a + o;
}
function to({ type: e, remoteTranslationLoaderParams: t, loadTranslations: n }) {
	let { cacheUrl: r, projectId: i, _versionId: a, _branchId: o } = t;
	switch (e) {
		case "remote":
		case "gt-remote": return i ? $a({
			cacheUrl: r,
			projectId: i,
			_versionId: a,
			_branchId: o,
			customMapping: ya().getCustomMapping()
		}) : no(F({
			whatHappened: "Loading translations from a remote store needs a projectId. No translations will be loaded.",
			fix: "Add projectId to the I18nCache config, or set cacheUrl to null to disable translation loading"
		}));
		case "custom": return n;
		case "disabled": return r === null ? async () => ({}) : no(F({
			whatHappened: "No translation loader found. No translations will be loaded.",
			fix: "Add projectId to the I18nCache config (to load from the GT remote store), provide a loadTranslations function, or set cacheUrl to null to disable translation loading"
		}));
	}
}
function no(e) {
	let t = !1;
	return async (n) => (t || (t = !0, ca.warn("I18nCache: " + e)), {});
}
async function ro(e, t, n) {
	let r = e.get(t);
	r || (r = n(), e.set(t, r));
	try {
		return await r;
	} finally {
		e.delete(t);
	}
}
var io = class {
	constructor({ load: e, ttl: t }) {
		this.cache = /* @__PURE__ */ new Map(), this.pendingLoads = /* @__PURE__ */ new Map(), this.loadResource = e, this.ttl = t === null ? -1 : t ?? 6e4;
	}
	get(e) {
		let t = this.cache.get(e);
		if (t && !this.isExpired(t)) return t.value;
	}
	set(e, t, { expiresAt: n = this.getExpiresAt() } = {}) {
		this.cache.set(e, {
			expiresAt: n,
			value: t
		});
	}
	async getOrLoad(e) {
		return this.get(e) ?? await this.load(e);
	}
	load(e) {
		return ro(this.pendingLoads, e, () => this.loadResource(e).then((t) => (this.set(e, t), t)));
	}
	getExpiresAt() {
		return this.ttl <= 0 ? this.ttl : Date.now() + this.ttl;
	}
	isExpired(e) {
		return e.expiresAt === 0 || e.expiresAt > 0 && e.expiresAt < Date.now();
	}
}, ao = {
	maxConcurrentRequests: 100,
	maxBatchSize: 25,
	batchInterval: 50
};
function oo(e, t, n = !1) {
	if (e === void 0 || !Number.isFinite(e)) return t;
	let r = n ? Math.trunc(e) : e;
	return r > 0 ? r : t;
}
function so(e) {
	return {
		maxConcurrentRequests: oo(e?.maxConcurrentRequests, ao.maxConcurrentRequests, !0),
		maxBatchSize: oo(e?.maxBatchSize, ao.maxBatchSize, !0),
		batchInterval: oo(e?.batchInterval, ao.batchInterval)
	};
}
var co = class {
	constructor({ init: e, translateMany: t, onMiss: n, batchConfig: r }) {
		this.pendingTranslations = /* @__PURE__ */ new Map(), this.queue = [], this.batchTimer = null, this.activeRequests = 0, this.cache = structuredClone(e), this.translateMany = t, this.batchConfig = so(r), this.onMiss = n;
	}
	get(e) {
		let t = this.getCacheKey(e);
		return this.cache[t];
	}
	async miss(e) {
		let t = this.getCacheKey(e), n = await ro(this.pendingTranslations, t, () => this.translate(e));
		return n != null && this.onMiss?.(t, n), n;
	}
	getInternalCache() {
		return structuredClone(this.cache);
	}
	getCacheKey(e) {
		return Pa(e.message, e.options);
	}
	translate(e) {
		let t = this.enqueueTranslation(e);
		return this.queue.length >= this.batchConfig.maxBatchSize ? this.flushNow() : this.scheduleBatch(), t;
	}
	update(e) {
		this.cache = {
			...this.cache,
			...e
		};
	}
	flushNow() {
		this.batchTimer &&= (clearTimeout(this.batchTimer), null), this.drainQueue();
	}
	scheduleBatch() {
		this.batchTimer ||= setTimeout(() => {
			this.batchTimer = null, this.drainQueue();
		}, this.batchConfig.batchInterval);
	}
	drainQueue() {
		for (; this.queue.length > 0 && this.activeRequests < this.batchConfig.maxConcurrentRequests;) {
			let e = this.queue.splice(0, this.batchConfig.maxBatchSize);
			this.sendBatchRequest(e);
		}
		this.queue.length > 0 && this.scheduleBatch();
	}
	enqueueTranslation(e) {
		let t = this.getCacheKey(e), n = e.options, r = n;
		return new Promise((i, a) => {
			this.queue.push({
				key: t,
				source: e.message,
				metadata: {
					hash: t,
					...r.$context && { context: r.$context },
					...r.$id && { id: r.$id },
					...r.$maxChars != null && { maxChars: Math.abs(r.$maxChars) },
					...r.$requiresReview === !0 && { requiresReview: !0 },
					dataFormat: n.$format
				},
				resolve: (e) => i(e),
				reject: a
			});
		});
	}
	async sendBatchRequest(e) {
		this.activeRequests++;
		let t = lo(e), n = await this.sendBatchRequestWithErrorHandling(e, t);
		n && this.handleTranslationResponse(e, n), this.activeRequests--;
	}
	async sendBatchRequestWithErrorHandling(e, t) {
		try {
			return await this.translateMany(t);
		} catch (t) {
			for (let n of e) n.reject(t);
			return;
		}
	}
	handleTranslationResponse(e, t) {
		for (let n of e) {
			let { key: e } = n, r = t[e];
			if (r && r.success) {
				let t = r.translation;
				this.cache[e] = t, n.resolve(t);
			} else n.reject(r?.error);
		}
	}
};
function lo(e) {
	return e.reduce((e, t) => (e[t.key] = {
		source: t.source,
		metadata: t.metadata
	}, e), {});
}
var uo = class extends Error {
	constructor(e) {
		super(`I18nCache: source dictionary entry ${e} is not defined`), this.name = "DictionarySourceNotFoundError";
	}
};
async function fo({ key: e, sourceValue: t, targetValue: n, translateEntry: r }) {
	if (Wa(n) !== void 0 || Ba(n) && !Ba(t)) return Va(n);
	let i = Wa(t);
	if (i !== void 0) return await r(e, i);
	if (!Ba(t)) throw new uo(e);
	let a = Ba(n) ? n : {}, o = /* @__PURE__ */ new Set([...Object.keys(t), ...Object.keys(a)]), s = await Promise.all(Array.from(o).map(async (n) => {
		let i = e ? `${e}.${n}` : n;
		za(n, i);
		let o = t[n];
		return o === void 0 ? [n, Va(a[n])] : [n, await fo({
			key: i,
			sourceValue: o,
			targetValue: a[n],
			translateEntry: r
		})];
	}));
	return Object.fromEntries(s);
}
function po(e) {
	return {
		entry: e.entry,
		options: structuredClone(e.options)
	};
}
var mo = class {
	constructor({ init: e, runtimeTranslate: t }) {
		this.pendingTranslations = /* @__PURE__ */ new Map(), this.pendingMaterializations = /* @__PURE__ */ new Map(), this.cache = structuredClone(e), this.runtimeTranslate = t;
	}
	getEntry(e) {
		let t = Wa(Ha(this.cache, e));
		if (t !== void 0) return po(t);
	}
	getValue(e) {
		let t = Ha(this.cache, e);
		if (t !== void 0) return Va(t);
	}
	setValue(e, t) {
		Ua(this.cache, e, Va(t));
	}
	getInternalCache() {
		return Va(this.cache);
	}
	update(e) {
		ho(this.cache, e);
	}
	async materializeValue(e, t, n = Ha(this.cache, e)) {
		return ro(this.pendingMaterializations, e, () => fo({
			key: e,
			sourceValue: t,
			targetValue: n,
			translateEntry: async (e, t) => Ga(await this.materializeEntry(e, t))
		}).then((t) => (this.setValue(e, t), t)));
	}
	async materializeEntry(e, t) {
		return po(await ro(this.pendingTranslations, e, () => this.runtimeTranslate(e, t).then((t) => {
			Ua(this.cache, e, t);
			let n = Wa(t);
			if (n === void 0) throw Error("DictionaryCache materializeEntry did not return a DictionaryEntry");
			return po(n);
		})));
	}
};
function ho(e, t) {
	for (let [n, r] of Object.entries(t)) {
		let t = e[n];
		Ba(t) && Ba(r) ? ho(t, r) : e[n] = Va(r);
	}
}
var go = 12e3, _o = class {
	constructor(e) {
		vo(e), this.config = {
			projectId: e.projectId,
			devApiKey: e.devApiKey,
			apiKey: e.apiKey,
			runtimeUrl: e.runtimeUrl,
			modelProvider: e.modelProvider,
			cacheExpiryTime: e.cacheExpiryTime,
			batchConfig: e.batchConfig,
			runtimeTranslation: e.runtimeTranslation,
			_versionId: e._versionId
		};
		let t = to({
			loadTranslations: e.loadTranslations,
			type: ia(e),
			remoteTranslationLoaderParams: {
				cacheUrl: e.cacheUrl,
				projectId: e.projectId,
				_versionId: e._versionId,
				_branchId: e._branchId
			}
		}), n = e.loadDictionary ?? (() => Promise.resolve({}));
		this.createTranslateMany = Qa(ya().getGTClass(), this.config.runtimeTranslation?.timeout ?? go, {
			...this.config.modelProvider && { modelProvider: this.config.modelProvider },
			...this.config.runtimeTranslation?.metadata
		});
		let r = this.config.cacheExpiryTime;
		this.translations = new io({
			ttl: r,
			load: async (e) => this.createTranslationsCache(e, await t(e))
		}), this.dictionaries = new io({
			ttl: r,
			load: async (e) => this.createDictionaryCache(e, await n(e))
		});
		let i = ya().getDefaultLocale();
		this.dictionaries.set(i, this.createDictionaryCache(i, e.dictionary ?? {}), { expiresAt: -1 });
	}
	createTranslationsCache(e, t) {
		return new co({
			init: t,
			translateMany: this.createTranslateMany(e),
			batchConfig: this.config.batchConfig,
			onMiss: (t, n) => this.onTranslationsCacheMiss?.({
				locale: e,
				hash: t,
				translation: n
			})
		});
	}
	createDictionaryCache(e, t) {
		return new mo({
			init: t,
			runtimeTranslate: (t, n) => this.translateDictionaryEntry(e, t, n)
		});
	}
	getVersionId() {
		return this.config._versionId;
	}
	updateTranslations(e) {
		for (let t in e) {
			let n = this.translations.get(t);
			n ? n.update(e[t]) : this.translations.set(t, this.createTranslationsCache(t, e[t]));
		}
	}
	updateDictionaries(e) {
		for (let t in e) {
			let n = this.dictionaries.get(t);
			n ? n.update(e[t]) : this.dictionaries.set(t, this.createDictionaryCache(t, e[t]));
		}
	}
	async loadTranslations(e) {
		return this.guardAsync({}, async () => {
			let t = this._resolveCacheLocale(e);
			return t ? (await this.translations.getOrLoad(t)).getInternalCache() : {};
		});
	}
	async loadDictionary(e) {
		return this.guardAsync({}, async () => {
			let t = this._resolveCacheLocale(e);
			return t ? (await this.dictionaries.getOrLoad(t)).getInternalCache() : this.getDefaultDictionaryCache()?.getInternalCache() ?? {};
		});
	}
	lookupDictionary(e, t) {
		return this.guard(void 0, () => this.dictionaries.get(this.resolveDictionaryCacheLocale(e))?.getEntry(t));
	}
	lookupDictionaryObj(e, t) {
		return this.guard(void 0, () => this.dictionaries.get(this.resolveDictionaryCacheLocale(e))?.getValue(t));
	}
	async getLookupDictionary(e) {
		return this.guardAsync({
			lookupDictionary: () => void 0,
			lookupDictionaryObj: () => void 0
		}, async () => {
			let t = this._resolveCacheLocale(e), n = t ? await this.dictionaries.getOrLoad(t) : this.getDefaultDictionaryCache();
			return {
				lookupDictionary: (e) => n?.getEntry(e),
				lookupDictionaryObj: (e) => n?.getValue(e)
			};
		});
	}
	async lookupDictionaryWithFallback(e, t) {
		return this.guardAsync(void 0, async () => {
			let n = this._resolveCacheLocale(e);
			if (!n) return this.getSourceDictionaryEntry(t);
			let r = await this.dictionaries.getOrLoad(n);
			return r.getEntry(t) ?? await r.materializeEntry(t, this.getSourceDictionaryEntry(t));
		});
	}
	async lookupDictionaryObjWithFallback(e, t) {
		return this.guardAsync(void 0, async () => {
			let n = this._resolveCacheLocale(e);
			if (!n) return this.getSourceDictionaryObject(t);
			let r = await this.dictionaries.getOrLoad(n), i = r.getValue(t), a = this.getSourceDictionaryObject(t, { throwOnMissing: !1 });
			if (a === void 0) {
				if (i !== void 0) return i;
				throw new uo(t);
			}
			return await r.materializeValue(t, a, i);
		});
	}
	async translateDictionaryEntry(e, t, n) {
		let r = await this.lookupTranslationWithFallbackResolved(e, n.entry, Ka(n.options));
		if (typeof r != "string") throw Error(`Dictionary entry "${t}" could not be translated into a string. Check the source entry and translation loader output.`);
		return r;
	}
	getSourceDictionaryEntry(e) {
		let t = this.getDefaultDictionaryCache()?.getEntry(e);
		if (t === void 0) throw new uo(e);
		return t;
	}
	getSourceDictionaryObject(e, { throwOnMissing: t = !0 } = {}) {
		let n = this.getDefaultDictionaryCache()?.getValue(e);
		if (n === void 0 && t) throw new uo(e);
		return n;
	}
	getDefaultDictionaryCache() {
		return this.dictionaries.get(ya().getDefaultLocale());
	}
	resolveDictionaryCacheLocale(e) {
		return this._resolveCacheLocale(e) ?? ya().getDefaultLocale();
	}
	lookupTranslation(e, t, n) {
		return this.guard(void 0, () => {
			let { translationLocale: r, options: i } = this.resolveLookupParams(e, n);
			return r ? this.translations.get(r)?.get({
				message: t,
				options: i
			}) : t;
		});
	}
	async lookupTranslationWithFallback(e, t, n) {
		return this.guardAsync(void 0, () => this.lookupTranslationWithFallbackResolved(e, t, n));
	}
	async getLookupTranslation(e) {
		return this.guardAsync((e) => e, async () => {
			let t = this._resolveCacheLocale(e);
			if (!t) return (e) => e;
			let n = await this.translations.getOrLoad(t), r = async (e = []) => {}, i = (e, r = {}) => this.guard(void 0, () => {
				let { translationLocale: i, options: a } = this.resolveLookupParams(r.$locale ?? t, r);
				return i ? (i === t ? n : this.translations.get(i))?.get({
					message: e,
					options: a
				}) : e;
			});
			return Object.assign(i, { prefetchEntries: r }), i;
		});
	}
	guard(e, t) {
		try {
			return t();
		} catch (t) {
			return this.handleError(t), e;
		}
	}
	async guardAsync(e, t) {
		try {
			return await t();
		} catch (t) {
			return this.handleError(t), e;
		}
	}
	handleError(e) {
		if (e instanceof uo) throw e;
		switch (oa()) {
			case "development": throw e;
			default: ca.error("I18nCache: " + e);
		}
	}
	_resolveLocale(e) {
		let t = ya(), n = t.determineLocale(e);
		if (!t.isValidLocale(e) || !n) throw Error(`Locale "${e}" is not valid. Use a valid BCP 47 locale code or add a custom mapping.`);
		return n;
	}
	_resolveCacheLocale(e) {
		let t = this._resolveLocale(e), n = ya();
		if (n.requiresTranslation(t)) return t;
		let r = n.resolveAliasLocale(n.standardizeLocale(e));
		if (n.requiresTranslation(r)) return r;
	}
	resolveLookupParams(e, t) {
		let n = this._resolveCacheLocale(e);
		return {
			translationLocale: n,
			options: n ? this.resolveLookupOptions(t, n) : t
		};
	}
	resolveLookupOptions(e = {}, t) {
		return e.$locale ? {
			...e,
			$locale: t ?? this._resolveCacheLocale(e.$locale) ?? this._resolveLocale(e.$locale)
		} : e;
	}
	async lookupTranslationWithFallbackResolved(e, t, n) {
		let { translationLocale: r, options: i } = this.resolveLookupParams(e, n);
		if (!r) return t;
		let a = await this.translations.getOrLoad(r), o = a.get({
			message: t,
			options: i
		});
		return o ??= await a.miss({
			message: t,
			options: i
		}), o;
	}
};
function vo(e) {
	if (e.runtimeUrl && e.runtimeUrl !== "https://api.gtx.dev" && (e.projectId || ca.warn("I18nCache: " + F({
		whatHappened: "Runtime translation needs a projectId",
		fix: "Add projectId to the I18nCache config or disable runtime translation"
	})), !e.devApiKey && !e.apiKey && ca.warn("I18nCache: " + F({
		whatHappened: "Runtime translation needs devApiKey or apiKey",
		fix: "Add credentials to the I18nCache config or disable runtime translation"
	}))), e.loadDictionary && !e.dictionary) throw ca.error("I18nCache: " + F({
		whatHappened: "loadDictionary needs a source dictionary",
		fix: "Provide dictionary so the default locale has source content"
	})), Error("Validation errors occurred");
}
function yo(e) {
	let t = "hash" in e ? e.hash : Pa(e.message, e.options);
	return `${e.locale}:${t}`;
}
// ../../node_modules/.pnpm/@generaltranslation+react-core@11.4.18_react@19.3.0/node_modules/@generaltranslation/react-core/dist/hooks/utils/getFormatLocales.mjs
var bo = [];
function xo({ locale: e, enableI18n: t, localesProp: n = bo }) {
	let r = ya().getDefaultLocale();
	return t && ya().requiresTranslation(e) ? [
		...n,
		e,
		r
	] : [r];
}
// ../../node_modules/.pnpm/@generaltranslation+react-core@11.4.18_react@19.3.0/node_modules/@generaltranslation/react-core/dist/i18n-cache/singleton-operations.mjs
function So() {
	return na();
}
function Co(e) {
	ra(e);
}
// ../../node_modules/.pnpm/@generaltranslation+react-core@11.4.18_react@19.3.0/node_modules/@generaltranslation/react-core/dist/functions/helpers/getTranslationsSnapshot.mjs
async function wo(e) {
	let t = So();
	try {
		return { [e]: await t.loadTranslations(e) };
	} catch (t) {
		return console.warn(F({
			source: "@generaltranslation/react-core",
			severity: "Warning",
			whatHappened: `Could not load translations for locale "${e}", so content for this locale renders untranslated`,
			why: "the translation loader failed, usually because translations for this locale have not been generated yet",
			fix: "Generate translations for this locale, or check your loadTranslations configuration.",
			details: oe(t)
		})), {};
	}
}
var To = "generaltranslation.locale-reset", Eo = "server-render", Do = Symbol.for("generaltranslation.react-core.ReactI18nConfig"), Oo = class extends pa {
	renderStrategy;
	localeCookieName;
	regionCookieName;
	enableI18nCookieName;
	constructor(e = {}, t = Eo) {
		super(e), Mo(t), Object.defineProperty(this, Do, { value: !0 }), this.renderStrategy = t, this.localeCookieName = e.localeCookieName ?? "generaltranslation.locale", this.regionCookieName = e.regionCookieName ?? "generaltranslation.region", this.enableI18nCookieName = e.enableI18nCookieName ?? "generaltranslation.enable-i18n";
	}
	getRenderStrategy() {
		return this.renderStrategy;
	}
	getLocaleCookieName() {
		return this.localeCookieName;
	}
	getRegionCookieName() {
		return this.regionCookieName;
	}
	getEnableI18nCookieName() {
		return this.enableI18nCookieName;
	}
	isIdTaggingEnabled() {
		return this.runtimeConfig._tagIds === !0;
	}
};
function ko() {
	let e = ya();
	if (No(e)) return e;
	throw Error(F({
		source: "@generaltranslation/react-core",
		severity: "Error",
		whatHappened: "Cannot read ReactI18nConfig after base I18nConfig setup.",
		why: "the internal I18nConfig singleton was initialized without react-core render strategy support",
		fix: "Initialize GT through gt-react or @generaltranslation/react-core/pure."
	}));
}
function Ao(e) {
	ba(e);
}
function jo(e = {}, t = Eo) {
	let n = new Oo(e, t);
	return Ao(n), n;
}
function Mo(e) {
	if (e !== "SPA" && e !== "server-render") throw Error(F({
		source: "@generaltranslation/react-core",
		severity: "Error",
		whatHappened: "Invalid React render strategy.",
		why: `the render strategy must be "SPA" or "server-render", but received "${String(e)}"`,
		fix: "Initialize GT through gt-react or pass a valid render strategy."
	}));
}
function No(e) {
	if (e instanceof Oo) return !0;
	let t = e;
	return t[Do] === !0 && typeof t.getRenderStrategy == "function" && typeof t.getLocaleCookieName == "function" && typeof t.getRegionCookieName == "function" && typeof t.getEnableI18nCookieName == "function";
}
// ../../node_modules/.pnpm/@generaltranslation+react-core@11.4.18_react@19.3.0/node_modules/@generaltranslation/react-core/dist/condition-store/singleton-operations.mjs
var { getConditionStore: Po, setConditionStore: Fo, isConditionStoreInitialized: Io } = ja(F({
	source: "@generaltranslation/react-core",
	severity: "Error",
	whatHappened: "Cannot read GT runtime context before it has been initialized",
	why: "the internal ConditionStore is unavailable",
	fix: "Call initializeGT() during setup (gt-next runs this automatically) and add a <GTProvider> at the root of your component tree."
}));
// ../../node_modules/.pnpm/@generaltranslation+react-core@11.4.18_react@19.3.0/node_modules/@generaltranslation/react-core/dist/utils/rendering/createRenderVariable.mjs
function Lo({ Currency: e, GtInternalCurrency: t, DateTime: r, GtInternalDateTime: i, Num: a, GtInternalNum: o, RelativeTime: s, GtInternalRelativeTime: c, Var: l, GtInternalVar: u }) {
	return function({ variableType: d, variableValue: f, variableOptions: p, locales: m, enableI18n: h, injectionType: g }) {
		let _ = {
			_locale: m[0] ?? "en",
			_enableI18n: h
		};
		if (d === "n") {
			let e = g === "automatic" ? a : o, t = p;
			return n(e, {
				..._,
				options: t,
				children: f
			});
		}
		if (d === "d") {
			let e = g === "automatic" ? r : i, t = p;
			return n(e, {
				..._,
				options: t,
				children: f
			});
		}
		if (d === "c") {
			let r = g === "automatic" ? e : t, i = p;
			return n(r, {
				..._,
				options: i,
				children: f
			});
		}
		if (d === "rt") {
			let e = g === "automatic" ? s : c, t = p;
			if (typeof f == "number" && t?.unit) return n(e, {
				..._,
				value: f,
				unit: t.unit,
				baseDate: t?.baseDate,
				options: t
			});
			let r = f instanceof Date ? f : typeof f == "string" || typeof f == "number" ? new Date(f) : void 0;
			return n(e, {
				..._,
				date: r && !isNaN(r.getTime()) ? r : void 0,
				baseDate: t?.baseDate,
				options: t
			});
		}
		let v = f;
		return n(g === "automatic" ? u : l, {
			..._,
			children: v
		});
	};
}
// ../../node_modules/.pnpm/@generaltranslation+react-core@11.4.18_react@19.3.0/node_modules/@generaltranslation/react-core/dist/utils/variables/getVariableName.mjs
var Ro = {
	variable: "value",
	number: "n",
	datetime: "date",
	currency: "cost",
	relativetime: "time"
};
function zo(e = {}, t) {
	return typeof e.name == "string" ? e.name : `_gt_${Ro[t] || "value"}_${e["data-_gt"]?.id}`;
}
// ../../node_modules/.pnpm/@generaltranslation+react-core@11.4.18_react@19.3.0/node_modules/@generaltranslation/react-core/dist/utils/variables/_getVariableProps.mjs
function Bo(e) {
	return typeof e == "object" && !!e && "data-_gt" in e && typeof e["data-_gt"] == "object" && !!e["data-_gt"] && "transformation" in e["data-_gt"] && e["data-_gt"]?.transformation === "variable";
}
function Vo(e) {
	let t = e["data-_gt"]?.variableType || "variable";
	return {
		variableName: zo(e, t),
		variableType: zi(t),
		injectionType: e["data-_gt"]?.injectionType || "manual",
		variableValue: (() => {
			if (e.value !== void 0) return e.value;
			if (e.date !== void 0) return e.date;
			if (e["data-_gt-unformatted-value"] !== void 0) return e["data-_gt-unformatted-value"];
			if (e.children !== void 0) return e.children;
		})(),
		variableOptions: (() => {
			let t = {
				...e.currency !== void 0 && { currency: e.currency },
				...e.unit !== void 0 && { unit: e.unit },
				...e.baseDate !== void 0 && { baseDate: e.baseDate },
				...e.options !== void 0 && e.options
			};
			return Object.keys(t).length ? t : typeof e["data-_gt-variable-options"] == "string" ? JSON.parse(e["data-_gt-variable-options"]) : e["data-_gt-variable-options"] || void 0;
		})()
	};
}
// ../../node_modules/.pnpm/@generaltranslation+react-core@11.4.18_react@19.3.0/node_modules/@generaltranslation/react-core/dist/utils/rendering/getGTTag.mjs
function Ho(e) {
	return e && e.props && e.props["data-_gt"] ? e.props["data-_gt"] : null;
}
// ../../node_modules/.pnpm/@generaltranslation+react-core@11.4.18_react@19.3.0/node_modules/@generaltranslation/react-core/dist/utils/plurals/getPluralBranch.mjs
function Uo(e, t, n) {
	let r = "", i = null;
	return typeof e == "number" && !i && n && (r = Li(e, Object.keys(n).filter(Ii), t)), r && !i && (i = n[r]), i;
}
// ../../node_modules/.pnpm/@generaltranslation+react-core@11.4.18_react@19.3.0/node_modules/@generaltranslation/react-core/dist/utils/rendering/renderDefaultChildren.shared.mjs
function Wo({ renderVariable: e }) {
	return function({ children: t, defaultLocale: n = "en", enableI18n: r }) {
		let i = (t) => {
			let i = Ho(t);
			if (Bo(t.props)) {
				let { variableType: i, variableValue: a, variableOptions: o, injectionType: s } = Vo(t.props);
				return e({
					variableType: i,
					variableValue: a,
					variableOptions: o,
					locales: [n],
					enableI18n: r,
					injectionType: s
				});
			}
			if (i?.transformation === "plural") {
				let e = i.branches || {};
				return typeof t.props.n == "number" ? s(Uo(t.props.n, [n], e) ?? t.props.children) : t.props.children == null ? null : s(t.props.children);
			}
			if (i?.transformation === "branch") {
				let { children: e, branch: n } = t.props, r = i.branches || {}, a = n == null || n === "" ? void 0 : n.toString();
				return s(a && r[a] !== void 0 ? r[a] : e);
			}
			return i?.transformation === "fragment" ? a.createElement(a.Fragment, {
				key: t.props.key,
				children: s(t.props.children)
			}) : t.props.children ? a.cloneElement(t, {
				...t.props,
				"data-_gt": void 0,
				children: s(t.props.children)
			}) : a.cloneElement(t, {
				...t.props,
				"data-_gt": void 0
			});
		}, o = (e) => a.isValidElement(e) ? i(e) : e, s = (e) => Array.isArray(e) ? a.Children.map(e, o) : o(e);
		return s(t);
	};
}
// ../../node_modules/.pnpm/@generaltranslation+react-core@11.4.18_react@19.3.0/node_modules/@generaltranslation/react-core/dist/utils/rendering/renderTranslatedChildren.shared.mjs
function Go({ renderVariable: e }) {
	let t = Wo({ renderVariable: e });
	function r({ sourceElement: e, targetElement: n, locales: r = ["en"], enableI18n: o }) {
		let { props: s } = e, c = s["data-_gt"], l = c?.transformation, u = n.d, d = {};
		if (u && Object.entries(Ht).forEach(([e, t]) => {
			u[e] && (d[t] = u[e]);
		}), l === "plural") {
			let a = e.props.n;
			return typeof a == "number" ? i({
				source: Uo(a, r, c.branches || {}) ?? e.props.children,
				target: Uo(a, r, n.d?.b || {}) ?? n.c,
				locales: r,
				enableI18n: o
			}) : t({
				children: e,
				defaultLocale: r[0],
				enableI18n: o
			});
		}
		if (l === "branch") {
			let { branch: e, children: t } = s, a = e == null || e === "" ? void 0 : e.toString(), l = c.branches || {}, u = n.d?.b || {};
			return i({
				source: a && l[a] !== void 0 ? l[a] : t,
				target: a && u[a] !== void 0 ? u[a] : n.c,
				locales: r,
				enableI18n: o
			});
		}
		return l === "fragment" && n.c ? a.createElement(a.Fragment, {
			key: e.props.key,
			children: i({
				source: s.children,
				target: n.c,
				locales: r,
				enableI18n: o
			})
		}) : s?.children && n?.c ? a.cloneElement(e, {
			...s,
			...d,
			"data-_gt": void 0,
			children: i({
				source: s.children,
				target: n.c,
				locales: r,
				enableI18n: o
			})
		}) : t({
			children: e,
			defaultLocale: r[0],
			enableI18n: o
		});
	}
	function i({ source: i, target: o, locales: s = ["en"], enableI18n: c }) {
		if (o == null && i) return t({
			children: i,
			defaultLocale: s[0],
			enableI18n: c
		});
		if (typeof o == "string") return o;
		if (Array.isArray(o) && !Array.isArray(i) && i && (i = [i]), Array.isArray(i) && Array.isArray(o)) {
			let t = {}, l = {}, u = {}, d = i.filter((e) => {
				if (a.isValidElement(e)) {
					if (Bo(e.props)) {
						let { variableName: n, variableValue: r, variableOptions: i, injectionType: a } = Vo(e.props);
						t[n] = r, l[n] = i, u[n] = a;
					} else return !0;
				}
				return !1;
			}), f = (e) => d.find((t) => {
				let n = Ho(t);
				return n?.id !== void 0 && n.id === e.i;
			}) || d.shift();
			return o.map((i, o) => {
				if (typeof i == "string") return n(a.Fragment, { children: i }, `string_${o}`);
				if (ze(i)) return n(a.Fragment, { children: e({
					variableType: i.v || "v",
					variableValue: t[i.k],
					variableOptions: l[i.k],
					locales: s,
					enableI18n: c,
					injectionType: u[i.k] || "manual"
				}) }, `var_${o}`);
				let d = f(i);
				return d ? n(a.Fragment, { children: r({
					sourceElement: d,
					targetElement: i,
					locales: s,
					enableI18n: c
				}) }, `element_${o}`) : null;
			});
		}
		if (o && typeof o == "object" && !Array.isArray(o)) {
			let t = ze(o) ? "variable" : "element";
			if (a.isValidElement(i)) {
				if (t === "element") return r({
					sourceElement: i,
					targetElement: o,
					locales: s,
					enableI18n: c
				});
				if (Bo(i.props)) {
					let { variableValue: t, variableOptions: n, variableType: r, injectionType: a } = Vo(i.props);
					return e({
						variableType: r,
						variableValue: t,
						variableOptions: n,
						locales: s,
						enableI18n: c,
						injectionType: a
					});
				}
			}
		}
		return t({
			children: i,
			defaultLocale: s[0],
			enableI18n: c
		});
	}
	return i;
}
// ../../node_modules/.pnpm/@generaltranslation+react-core@11.4.18_react@19.3.0/node_modules/@generaltranslation/react-core/dist/utils/translation/resolveTagHash.mjs
function Ko() {
	let e = ya();
	return typeof e.isIdTaggingEnabled == "function" && e.isIdTaggingEnabled();
}
function qo(...e) {
	if (!Ko()) return;
	let t = Pa(...e);
	return e[1].$_hash = t, t;
}
// ../../node_modules/.pnpm/@generaltranslation+react-core@11.4.18_react@19.3.0/node_modules/@generaltranslation/react-core/dist/utils/rendering/renderPreparedT.shared.mjs
var Jo = { display: "contents" }, Yo = globalThis.navigator?.product === "ReactNative";
function Xo(e) {
	if (e == null || typeof e == "boolean" || e === "") return !0;
	if (Array.isArray(e)) return !e.some((e) => !Xo(e));
	if (f(e) && e.type === s) {
		let t = e.props.children;
		return t == null || Xo(t);
	}
	return !1;
}
function Zo(e, t) {
	return Yo || !Ko() ? e : f(e) && typeof e.type == "string" ? c(e, { "data-_gt-hash": t }) : Xo(e) ? e : u("span", {
		"data-_gt-hash": t,
		style: Jo
	}, e);
}
function Qo({ renderDefaultChildren: e, renderTranslatedChildren: t }) {
	function n({ taggedSourceChildren: e, targetJsxChildren: t, locale: n, defaultLocale: a, enableI18n: o, shouldTranslate: s, hash: c }) {
		let l = !s || t == null ? r({
			taggedSourceChildren: e,
			defaultLocale: a,
			enableI18n: o
		}) : i({
			taggedSourceChildren: e,
			targetJsxChildren: t,
			locales: [n, a],
			enableI18n: o
		});
		return c ? Zo(l, c) : l;
	}
	function r({ taggedSourceChildren: t, defaultLocale: n, enableI18n: r }) {
		return e({
			children: t,
			defaultLocale: n,
			enableI18n: r
		});
	}
	function i({ taggedSourceChildren: e, targetJsxChildren: n, locales: r, enableI18n: i }) {
		return t({
			source: e,
			target: n,
			locales: r,
			enableI18n: i
		});
	}
	return n;
}
// ../../node_modules/.pnpm/@generaltranslation+react-core@11.4.18_react@19.3.0/node_modules/@generaltranslation/react-core/dist/utils/rendering/createRenderPipeline.mjs
function $o(e) {
	let t = Lo(e), n = Wo({ renderVariable: t }), r = Go({ renderVariable: t });
	return {
		renderVariable: t,
		renderDefaultChildren: n,
		renderTranslatedChildren: r,
		renderPreparedT: Qo({
			renderDefaultChildren: n,
			renderTranslatedChildren: r
		})
	};
}
// ../../node_modules/.pnpm/@generaltranslation+react-core@11.4.18_react@19.3.0/node_modules/@generaltranslation/react-core/dist/i18n-store/singleton-operations.mjs
var es = Qi({
	namespace: "reactCore",
	key: "i18nStore",
	source: "@generaltranslation/react-core",
	notInitialized: () => rs()
}), ts = es.get, ns = es.set;
es.isInitialized;
function rs() {
	let e = F({
		source: "@generaltranslation/react-core",
		severity: "Error",
		whatHappened: "Cannot access I18nStore before it is initialized.",
		fix: ko().getRenderStrategy() === "SPA" ? "Initialize GT before reading GT runtime context." : "Add a <GTProvider> at the root of your component tree."
	});
	return Error(e);
}
// ../../node_modules/.pnpm/@generaltranslation+react-core@11.4.18_react@19.3.0/node_modules/@generaltranslation/react-core/dist/i18n-store/utils/subscriptions.mjs
function is(e, t) {
	return e.add(t), () => {
		e.delete(t);
	};
}
// ../../node_modules/.pnpm/@generaltranslation+react-core@11.4.18_react@19.3.0/node_modules/@generaltranslation/react-core/dist/i18n-store/utils/translations.mjs
function as(e, t) {
	let n = t.options.$_hash ?? Pa(t.message, t.options);
	return e?.[t.locale]?.[n];
}
// ../../node_modules/.pnpm/@generaltranslation+react-core@11.4.18_react@19.3.0/node_modules/@generaltranslation/react-core/dist/i18n-store/utils/dictionaries.mjs
function os(e, t) {
	return Wa(cs(e, t));
}
function ss(e, t) {
	return cs(e, t);
}
function cs(e, { locale: t, id: n }) {
	let r = e?.[t];
	if (!r) return;
	if (!n) return r;
	let i = r;
	for (let e of n.split(".")) {
		if (!ls(e) || !Ba(i) || !Object.prototype.hasOwnProperty.call(i, e)) return;
		i = i[e];
	}
	return i;
}
function ls(e) {
	return e !== "__proto__" && e !== "constructor" && e !== "prototype";
}
// ../../node_modules/.pnpm/@generaltranslation+react-core@11.4.18_react@19.3.0/node_modules/@generaltranslation/react-core/dist/i18n-store/I18nStore.mjs
function us(e) {
	if (e instanceof Error) return `${e.name}|${e.message}`;
	if (typeof e == "object" && e) try {
		return `object|${JSON.stringify(e)}`;
	} catch {
		return `object|${String(e)}`;
	}
	return `${typeof e}|${String(e)}`;
}
var ds = class {
	translateListeners = /* @__PURE__ */ new Set();
	dictionaryEntryListeners = /* @__PURE__ */ new Set();
	dictionaryObjectListeners = /* @__PURE__ */ new Set();
	loggedRuntimeTranslationErrors = /* @__PURE__ */ new Set();
	constructor() {}
	updateTranslations = (e) => {
		So().updateTranslations(e);
	};
	updateDictionaries = (e) => {
		So().updateDictionaries(e);
	};
	translate = async (e) => So().lookupTranslationWithFallback(e.locale, e.message, e.options).then(() => {
		this.emitTranslateEvent(e);
	}).catch((e) => this.logRuntimeTranslationError(e));
	translateDictionaryEntry = (e) => {
		So().lookupDictionaryWithFallback(e.locale, e.id).then(() => {
			this.emitDictionaryEvent(e);
		}).catch((e) => this.logRuntimeTranslationError(e));
	};
	translateDictionaryObject = (e) => {
		So().lookupDictionaryObjWithFallback(e.locale, e.id).then(() => {
			this.emitDictionaryEvent(e);
		}).catch((e) => this.logRuntimeTranslationError(e));
	};
	logRuntimeTranslationError(e) {
		let t = oe(e), n = us(e);
		if (!this.loggedRuntimeTranslationErrors.has(n)) {
			if (this.loggedRuntimeTranslationErrors.add(n), this.loggedRuntimeTranslationErrors.size > 100) {
				let e = this.loggedRuntimeTranslationErrors.values().next().value;
				e !== void 0 && this.loggedRuntimeTranslationErrors.delete(e);
			}
			console.error(F({
				source: "@generaltranslation/react-core",
				severity: "Error",
				whatHappened: "A runtime translation request failed.",
				wayOut: "Rendering falls back to untranslated content.",
				details: t
			}));
		}
	}
	subscribeToTranslate = (e, t) => {
		let n = yo(e);
		return is(this.translateListeners, (e) => {
			yo(e) === n && t();
		});
	};
	subscribeToTranslationEvents = (e) => is(this.translateListeners, e);
	subscribeToDictionaryEntryEvents = (e) => is(this.dictionaryEntryListeners, e);
	subscribeToDictionaryObjectEvents = (e) => is(this.dictionaryObjectListeners, e);
	getTranslateSnapshot = (e, t = {}) => as(t, e) ?? So().lookupTranslation(e.locale, e.message, e.options);
	getDictionaryEntrySnapshot = (e, t = {}) => os(t, e) ?? So().lookupDictionary(e.locale, e.id);
	getDictionaryObjectSnapshot = (e, t = {}) => ss(t, e) ?? So().lookupDictionaryObj(e.locale, e.id);
	emitTranslateEvent(e) {
		this.translateListeners.forEach((t) => t(e));
	}
	emitDictionaryEvent(e) {
		this.dictionaryEntryListeners.forEach((t) => t(e)), this.dictionaryObjectListeners.forEach((t) => {
			t(e);
		});
	}
};
// ../../node_modules/.pnpm/gt-i18n@1.0.40/node_modules/gt-i18n/dist/msgString-C-b5XBju.mjs
function fs(e, t) {
	return `${e}:${Ei(JSON.stringify(t))}`;
}
function ps(e, t = {}) {
	return t.$_hash == null ? Ve({
		context: t.$context,
		dataFormat: "STRING",
		maxChars: t.$maxChars,
		requiresReview: t.$requiresReview,
		source: e
	}) : t.$_hash;
}
function ms(e, t) {
	if (typeof e != "string") return t ? e.map((e, n) => ms(e, {
		...t,
		...t.$id && { $id: `${t.$id}.${n}` }
	})) : e;
	if (!t) return e;
	let n = {
		...t,
		$format: "STRING"
	}, r = ps(e, n);
	return fs(e, {
		...n,
		$_hash: r,
		$_source: e
	});
}
// ../../node_modules/.pnpm/gt-i18n@1.0.40/node_modules/gt-i18n/dist/index.mjs
function hs(e, t) {
	if (t?.$format === "STRING") return ms(e, t);
	if (typeof e != "string") return t ? e.map((e, n) => hs(e, {
		...t,
		...t.$id && { $id: `${t.$id}.${n}` }
	})) : e;
	if (!t) return e;
	let n = Sa(t), r;
	try {
		r = Vr(e, {
			locales: ["en"],
			variables: {
				...n,
				[ki]: "other"
			}
		});
	} catch {
		return ca.warn(Ca(e)), e;
	}
	let i = e, a = t.$_hash || Pa(e, {
		$format: "ICU",
		...t
	}), o = {
		...t,
		$_source: i,
		$_hash: a
	};
	return fs(r, o);
}
// ../../node_modules/.pnpm/@generaltranslation+react-core@11.4.18_react@19.3.0/node_modules/@generaltranslation/react-core/dist/context/context.mjs
var gs = Qi({
	namespace: "reactCore",
	key: "gtContext",
	source: "@generaltranslation/react-core",
	notInitialized: () => F({
		source: "@generaltranslation/react-core",
		severity: "Error",
		whatHappened: "Cannot read GTContext before it has been initialized",
		why: "the internal GTContext singleton is unavailable",
		fix: "Add a <GTProvider> at the root of your component tree."
	})
});
function _s() {
	return gs.isInitialized() || gs.set(l(void 0)), gs.get();
}
function vs() {
	let e = g(_s());
	if (e || ko().getRenderStrategy() === "SPA") return e;
	throw Error(ys());
}
function ys() {
	return F({
		source: "@generaltranslation/react-core",
		severity: "Error",
		whatHappened: "GT runtime context could not be read",
		why: "GTContext was accessed outside of a <GTProvider>",
		fix: "Add a <GTProvider> at the root of your component tree."
	});
}
// ../../node_modules/.pnpm/@generaltranslation+react-core@11.4.18_react@19.3.0/node_modules/@generaltranslation/react-core/dist/hooks/condition-store.mjs
function bs() {
	let e = vs();
	return e ? e.locale : Po().getLocale();
}
function xs() {
	let e = vs();
	return e ? e.enableI18n : Po().getEnableI18n();
}
// ../../node_modules/.pnpm/@generaltranslation+react-core@11.4.18_react@19.3.0/node_modules/@generaltranslation/react-core/dist/hooks/i18n-config.mjs
function Ss() {
	return x(() => ya().getDefaultLocale(), []);
}
// ../../node_modules/.pnpm/@generaltranslation+react-core@11.4.18_react@19.3.0/node_modules/@generaltranslation/react-core/dist/hooks/utils.mjs
function Cs() {
	let e = bs();
	return {
		locale: e,
		shouldTranslate: xs() && ya().requiresTranslation(e)
	};
}
// ../../node_modules/.pnpm/@generaltranslation+react-core@11.4.18_react@19.3.0/node_modules/@generaltranslation/react-core/dist/i18n-store/useI18nStore.mjs
function ws() {
	return vs()?.i18nStore || ts();
}
function Ts() {
	return vs()?.translationsSnapshot || {};
}
// ../../node_modules/.pnpm/@generaltranslation+react-core@11.4.18_react@19.3.0/node_modules/@generaltranslation/react-core/dist/hooks/utils/missing-translation.mjs
var Es = () => {};
function Ds() {
	return Es;
}
var Os = Ds, ks = Ds, As = () => 0;
// ../../node_modules/.pnpm/@generaltranslation+react-core@11.4.18_react@19.3.0/node_modules/@generaltranslation/react-core/dist/hooks/external-store/useTrackedTranslationResolver.mjs
function js(e = [], t, n) {
	let r = Ts(), i = ws(), a = ks(n), o = S(null);
	return o.current ??= /* @__PURE__ */ new Set(), Ms(e, o, t, n), h((e) => (yo(e), i.getTranslateSnapshot(e, r)), [
		i,
		r,
		a,
		!1,
		As(o, i.subscribeToTranslationEvents, yo)
	]);
}
function Ms(e, t, n, r) {
	let i = ws(), a = Ts(), o = x(() => e?.length > 0 && r && !1, [
		e,
		r,
		!1
	]), s = x(() => o ? e.map(({ message: e, ...t }) => {
		let r = t.$locale ?? n, i = {
			locale: r,
			message: e,
			options: Aa(r, t, "ICU")
		};
		return [i, yo(i)];
	}) : [], [
		n,
		o,
		e
	]);
	o && s.forEach(([, e]) => {
		t.current.add(e);
	}), v(() => {
		o && s.filter(([e]) => i.getTranslateSnapshot(e, a) == null).forEach(([e]) => i.translate(e));
	}, [
		o,
		i,
		s,
		a
	]);
}
// ../../node_modules/.pnpm/@generaltranslation+react-core@11.4.18_react@19.3.0/node_modules/@generaltranslation/react-core/dist/hooks/useGT.mjs
function Ns(e) {
	let { locale: t, shouldTranslate: n } = Cs(), r = Ss(), i = js(e, t, n);
	return h((e, a = {}) => {
		let o = Aa(a.$locale ?? t, a, "ICU");
		return Da(n ? {
			source: e,
			target: i({
				locale: o.$locale,
				message: e,
				options: o
			}),
			options: o,
			sourceLocale: r
		} : {
			options: o,
			source: e,
			sourceLocale: r
		});
	}, [
		r,
		t,
		n,
		i
	]);
}
// ../../node_modules/.pnpm/@generaltranslation+react-core@11.4.18_react@19.3.0/node_modules/@generaltranslation/react-core/dist/hooks/useMessages.mjs
function Ps(e) {
	let t = Ns(e);
	return h((e, n = {}) => {
		if (e == null) return e;
		let r = Fa(e) ?? {};
		return Ia(r) ? t(r.$_source, r) : t(e, n);
	}, [t]);
}
// ../../node_modules/.pnpm/@generaltranslation+react-core@11.4.18_react@19.3.0/node_modules/@generaltranslation/react-core/dist/components/variables/Currency.shared.mjs
function Fs({ _enableI18n: e, _locale: t, children: n, currency: r = "USD", options: i = {}, locales: a = [] }) {
	let o = xo({
		locale: t,
		enableI18n: e,
		localesProp: a
	}), s = ya().getGTClass();
	if (n == null) return null;
	let c = typeof n == "string" ? parseFloat(n) : n;
	return s.formatCurrency(c, r, {
		locales: o,
		...i
	});
}
// ../../node_modules/.pnpm/@generaltranslation+react-core@11.4.18_react@19.3.0/node_modules/@generaltranslation/react-core/dist/components/variables/Currency.mjs
function Is({ _enableI18n: e, _locale: t, ...n }) {
	return Fs({
		...n,
		_enableI18n: e ?? xs(),
		_locale: t ?? bs()
	});
}
function Ls(e) {
	return n(Is, { ...e });
}
Is._gtt = "variable-currency-automatic", Ls._gtt = "variable-currency";
// ../../node_modules/.pnpm/@generaltranslation+react-core@11.4.18_react@19.3.0/node_modules/@generaltranslation/react-core/dist/components/variables/DateTime.shared.mjs
function Rs({ _enableI18n: e, _locale: t, children: n, options: r = {}, locales: i = [] }) {
	let a = xo({
		locale: t,
		enableI18n: e,
		localesProp: i
	}), o = ya().getGTClass();
	return n == null ? null : o.formatDateTime(n, {
		locales: a,
		...r
	}).replace(/[\u200F\u202B\u202E]/g, "");
}
// ../../node_modules/.pnpm/@generaltranslation+react-core@11.4.18_react@19.3.0/node_modules/@generaltranslation/react-core/dist/components/variables/DateTime.mjs
function zs({ _enableI18n: e, _locale: t, ...n }) {
	return Rs({
		...n,
		_enableI18n: e ?? xs(),
		_locale: t ?? bs()
	});
}
function Bs(e) {
	return n(zs, { ...e });
}
zs._gtt = "variable-datetime-automatic", Bs._gtt = "variable-datetime";
// ../../node_modules/.pnpm/@generaltranslation+react-core@11.4.18_react@19.3.0/node_modules/@generaltranslation/react-core/dist/components/variables/Num.shared.mjs
function Vs({ _enableI18n: e, _locale: t, children: n, options: r = {}, locales: i = [] }) {
	let a = xo({
		locale: t,
		enableI18n: e,
		localesProp: i
	}), o = ya().getGTClass();
	if (n == null) return null;
	let s = typeof n == "string" ? parseFloat(n) : n;
	return o.formatNum(s, {
		locales: a,
		...r
	});
}
// ../../node_modules/.pnpm/@generaltranslation+react-core@11.4.18_react@19.3.0/node_modules/@generaltranslation/react-core/dist/components/variables/Num.mjs
function Hs({ _enableI18n: e, _locale: t, ...n }) {
	return Vs({
		...n,
		_enableI18n: e ?? xs(),
		_locale: t ?? bs()
	});
}
function Us(e) {
	return n(Hs, { ...e });
}
Hs._gtt = "variable-number-automatic", Us._gtt = "variable-number";
// ../../node_modules/.pnpm/@generaltranslation+react-core@11.4.18_react@19.3.0/node_modules/@generaltranslation/react-core/dist/components/variables/RelativeTime.shared.mjs
function Ws({ _enableI18n: e, _locale: t, date: n, children: r, value: i, unit: a, baseDate: o, locales: s = [], options: c = {} }) {
	let l = xo({
		locale: t,
		enableI18n: e,
		localesProp: s
	}), u = ya().getGTClass(), d = n ?? r;
	return i !== void 0 && a ? u.formatRelativeTime(i, a, {
		locales: l,
		numeric: c.numeric,
		style: c.style,
		localeMatcher: c.localeMatcher
	}) : d == null ? null : u.formatRelativeTimeFromDate(d, {
		locales: l,
		baseDate: o ?? /* @__PURE__ */ new Date(),
		numeric: c.numeric,
		style: c.style,
		localeMatcher: c.localeMatcher
	});
}
// ../../node_modules/.pnpm/@generaltranslation+react-core@11.4.18_react@19.3.0/node_modules/@generaltranslation/react-core/dist/components/variables/RelativeTime.mjs
function Gs({ _enableI18n: e, _locale: t, ...n }) {
	return Ws({
		...n,
		_enableI18n: e ?? xs(),
		_locale: t ?? bs()
	});
}
function Ks(e) {
	return n(Gs, { ...e });
}
Gs._gtt = "variable-relativetime-automatic", Ks._gtt = "variable-relativetime";
// ../../node_modules/.pnpm/@generaltranslation+react-core@11.4.18_react@19.3.0/node_modules/@generaltranslation/react-core/dist/components/variables/Var.mjs
function qs({ children: e }) {
	return e;
}
function Js({ children: e }) {
	return qs({ children: e });
}
function Ys({ children: e }) {
	return qs({ children: e });
}
Js._gtt = "variable-variable", Ys._gtt = "variable-variable-automatic";
// ../../node_modules/.pnpm/@generaltranslation+react-core@11.4.18_react@19.3.0/node_modules/@generaltranslation/react-core/dist/hooks/external-store.mjs
function Xs(e) {
	let t = ws(), n = Ts();
	return Os(), w((n) => t.subscribeToTranslate(e, n), () => t.getTranslateSnapshot(e, n), () => t.getTranslateSnapshot(e, n));
}
// ../../node_modules/.pnpm/@generaltranslation+react-core@11.4.18_react@19.3.0/node_modules/@generaltranslation/react-core/dist/utils/rendering/renderPipeline.mjs
var { renderVariable: Zs, renderDefaultChildren: Qs, renderTranslatedChildren: $s, renderPreparedT: ec } = $o({
	Currency: Ls,
	GtInternalCurrency: Is,
	DateTime: Bs,
	GtInternalDateTime: zs,
	Num: Us,
	GtInternalNum: Hs,
	RelativeTime: Ks,
	GtInternalRelativeTime: Gs,
	Var: Js,
	GtInternalVar: Ys
});
// ../../node_modules/.pnpm/@generaltranslation+react-core@11.4.18_react@19.3.0/node_modules/@generaltranslation/react-core/dist/utils/internal/addGTIdentifier.mjs
function tc(e, t = 0) {
	let n = t, r = (e) => {
		let { type: t, props: r } = e;
		n += 1;
		let i = {
			id: n,
			injectionType: "manual"
		}, a;
		try {
			a = typeof t == "function" ? t._gtt : void 0;
		} catch {}
		if (a) {
			let e = a.split("-");
			if ((e[1] === "automatic" || e[2] === "automatic") && (i.injectionType = "automatic"), e[0] === "translate" && (e[0] = "fragment"), e[0] === "variable" && (i.variableType = e?.[1] || "variable"), e[0] === "plural") {
				let e = Object.entries(r).reduce((e, [t, r]) => (Ii(t) && (e[t] = tc(r, n)), e), {});
				Object.keys(e).length && (i.branches = e);
			}
			if (e[0] === "branch") {
				let { children: e, branch: t, ...a } = r, o = Object.fromEntries(Object.entries(a).filter(([e]) => !e.startsWith("data-"))), s = Object.entries(o).reduce((e, [t, r]) => (e[t] = tc(r, n), e), {});
				Object.keys(s).length && (i.branches = s);
			}
			i.transformation = e[0];
		}
		return i;
	};
	function i(e) {
		let { props: t } = e, n = r(e), i = {
			...t,
			"data-_gt": n
		};
		return t.children && !n.variableType && (i.children = s(t.children)), e.type === a.Fragment && (i["data-_gt"].transformation = "fragment"), a.cloneElement(e, i);
	}
	function o(e) {
		return f(e) ? i(e) : e;
	}
	function s(e) {
		return Array.isArray(e) ? a.Children.map(e, o) : o(e);
	}
	return s(e);
}
// ../../node_modules/.pnpm/@generaltranslation+react-core@11.4.18_react@19.3.0/node_modules/@generaltranslation/react-core/dist/utils/internal/removeInjectedT.mjs
function nc(e) {
	return ac(e, 0);
}
function rc(e, t) {
	let { type: n, props: r } = e, i = oc(n);
	if (typeof r != "object" || !r) return e;
	if (i) {
		let { componentType: n, injectionType: a } = i;
		if (n === "variable") return e;
		if (n === "branch") return c(e, { ...Object.entries(r).reduce((e, [n, r]) => (e[n] = n !== "branch" && !n.startsWith("data-") ? ic(r, t) : r, e), {}) });
		if (n === "plural") return c(e, { ...Object.entries(r).reduce((e, [n, r]) => (e[n] = Ii(n) || n === "children" ? ic(r, t) : r, e), {}) });
		if (n === "derive") return c(e, {
			...r,
			..."children" in r && { children: ac(r.children, t + 1) }
		});
		if (n === "translate" && a === "automatic" && t > 0) return "children" in r ? ac(r.children, t) : void 0;
		n === "translate" && a === "automatic" && console.warn(sc);
	}
	return c(e, {
		...r,
		..."children" in r && { children: ac(r.children, t) }
	});
}
function ic(e, t) {
	return f(e) ? rc(e, t) : e;
}
function ac(e, t) {
	return Array.isArray(e) ? o.map(e, (e) => ic(e, t)) : ic(e, t);
}
function oc(e) {
	let t = typeof e == "function" && "_gtt" in e ? e._gtt : void 0;
	if (t == null || typeof t != "string") return;
	let n = t.split("-");
	return {
		componentType: n[0],
		injectionType: n[1] === "automatic" || n[2] === "automatic" ? "automatic" : "manual"
	};
}
var sc = "'@generaltranslation/react-core Warning: A <_T> component was found injected outside of a <Derive> boundary. This may affect translation resolution for this component.";
// ../../node_modules/.pnpm/@generaltranslation+react-core@11.4.18_react@19.3.0/node_modules/@generaltranslation/react-core/dist/utils/utils.mjs
function cc(e) {
	return a.isValidElement(e);
}
// ../../node_modules/.pnpm/@generaltranslation+react-core@11.4.18_react@19.3.0/node_modules/@generaltranslation/react-core/dist/utils/internal/writeChildrenAsObjects.mjs
var lc = (e) => {
	if (!e) return "";
	let { type: t, props: n } = e;
	if (t && typeof t == "function") {
		if ("displayName" in t && typeof t.displayName == "string" && t.displayName) return t.displayName;
		if ("name" in t && typeof t.name == "string" && t.name) return t.name;
	}
	return t && typeof t == "string" ? t : n.href ? "a" : n["data-_gt"]?.id ? `C${n["data-_gt"].id}` : "function";
}, uc = (e, t, n) => {
	let r = Object.entries(Ht).reduce((e, [n, r]) => {
		let i = t[r];
		return typeof i == "string" && (e[n] = i), e;
	}, {});
	if ((e === "plural" || e === "branch") && n) {
		let t = {};
		Object.entries(n).forEach(([e, n]) => {
			t[e] = pc(n);
		}), r = {
			...r,
			b: t,
			t: e === "plural" ? "p" : "b"
		};
	}
	return Object.keys(r).length ? r : void 0;
}, dc = (e) => {
	let { props: t } = e, n = { t: lc(e) };
	if (t["data-_gt"]) {
		let e = t["data-_gt"], r = e.transformation;
		if (r === "variable") {
			let n = e.variableType || "variable", r = zo(t, n), i = zi(n);
			return {
				i: e.id,
				k: r,
				v: i
			};
		}
		n.i = e.id, n.d = uc(r, t, e.branches);
	}
	return t.children && (n.c = pc(t.children)), n;
}, fc = (e) => cc(e) ? dc(e) : typeof e == "number" ? e.toString() : e;
function pc(e) {
	return Array.isArray(e) ? e.map(fc) : fc(e);
}
// ../../node_modules/.pnpm/@generaltranslation+react-core@11.4.18_react@19.3.0/node_modules/@generaltranslation/react-core/dist/utils/translation/prepareT.shared.mjs
function mc({ sourceChildren: e, params: t, locale: n }) {
	let r = hc(e), i = gc(r), a = _c({
		options: vc(t),
		locale: n
	});
	return qo(i, a), {
		taggedSourceChildren: r,
		sourceJsxChildren: i,
		targetOptions: a
	};
}
function hc(e) {
	return tc(nc(e));
}
function gc(e) {
	return pc(e);
}
function _c({ options: e, locale: t }) {
	return {
		...e,
		$locale: t
	};
}
function vc(e) {
	return {
		...e,
		$format: "JSX",
		$context: e.$context ?? e.context,
		$id: e.$id ?? e.id,
		$_hash: e.$_hash ?? e._hash,
		$maxChars: e.$maxChars ?? e.maxChars,
		$requiresReview: e.$requiresReview ?? e.requiresReview
	};
}
// ../../node_modules/.pnpm/@generaltranslation+react-core@11.4.18_react@19.3.0/node_modules/@generaltranslation/react-core/dist/utils/translation/usePrepareT.mjs
function yc({ sourceChildren: e, params: t, _locale: n, _enableI18n: r }) {
	let i = bs(), a = xs(), o = Ss(), s = n ?? i, c = r ?? a;
	return {
		defaultLocale: o,
		enableI18n: c,
		locale: s,
		shouldTranslate: c && ya().requiresTranslation(s),
		...x(() => mc({
			sourceChildren: e,
			params: t,
			locale: s
		}), [
			s,
			t,
			e
		])
	};
}
// ../../node_modules/.pnpm/@generaltranslation+react-core@11.4.18_react@19.3.0/node_modules/@generaltranslation/react-core/dist/components/translation/T.mjs
function bc(e) {
	return xc(e);
}
bc._gtt = "translate-client";
function xc({ children: e, _locale: t, _enableI18n: n, _renderPreparedT: r = ec, ...i }) {
	let { defaultLocale: a, locale: o, enableI18n: s, targetOptions: c, taggedSourceChildren: l, sourceJsxChildren: u, shouldTranslate: d } = yc({
		sourceChildren: e,
		params: i,
		_locale: t,
		_enableI18n: n
	}), f = Xs({
		locale: o,
		message: u,
		options: c
	}), p = S(null), m = r({
		taggedSourceChildren: l,
		targetJsxChildren: f,
		locale: o,
		defaultLocale: a,
		enableI18n: s,
		shouldTranslate: d,
		hash: c.$_hash
	});
	return p.current = m, m;
}
// ../../node_modules/.pnpm/@generaltranslation+react-core@11.4.18_react@19.3.0/node_modules/@generaltranslation/react-core/dist/context/InternalGTProvider.mjs
var Sc = _s();
function Cc({ children: e, translations: t, dictionaries: r, locale: i, region: a, enableI18n: o, setLocale: s, setRegion: c, setEnableI18n: l, i18nStore: u, onMissingTranslation: d, onMissingDictionaryEntry: f, onMissingDictionaryObj: p }) {
	let m = x(() => ({
		translationsSnapshot: t,
		dictionariesSnapshot: r ?? {},
		i18nStore: u,
		locale: i,
		region: a,
		enableI18n: o,
		setLocale: s,
		setRegion: c,
		setEnableI18n: l,
		onMissingTranslation: d,
		onMissingDictionaryEntry: f,
		onMissingDictionaryObj: p
	}), [
		t,
		r,
		u,
		i,
		a,
		o,
		s,
		c,
		l,
		d,
		f,
		p
	]);
	return v(() => {
		u.updateTranslations(t), u.updateDictionaries(r ?? {});
	}, [
		t,
		r,
		u
	]), n(Sc.Provider, {
		value: m,
		children: e
	});
}
// ../../node_modules/.pnpm/gt-react@11.4.18_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/gt-react/dist/LocalStorageTranslationCache-B66Ni5IM.mjs
var wc = /* @__PURE__ */ N({ LocalStorageTranslationCache: () => Pc });
function Tc(e, t = Date.now()) {
	for (let n of Object.keys(e)) e[n].exp <= t && delete e[n];
}
var Ec, Dc, Oc, kc, Ac, jc, Mc, Nc, Pc, Fc = M((() => {
	Ec = "gt:tx:", Dc = "gt:tx:purge:", Oc = 500, kc = 1e6, Ac = 864e5, jc = 3e5, Mc = .8, Nc = /* @__PURE__ */ new Map(), Pc = class {
		constructor({ locale: e, projectId: t, init: n, maxSize: r, ttl: i, purgeInterval: a }) {
			this._writeBuffer = {}, this._flushTimer = null, this._estimatedSize = 0, this._storageKey = `${Ec}${t}:${e}`, this._purgeTimestampKey = `${Dc}${t}:${e}`, this._maxSize = r ?? kc, this._ttl = i ?? Ac, this._purgeInterval = a ?? jc, n && this.initStorage(n), Nc.has(this._storageKey) && clearInterval(Nc.get(this._storageKey));
			let o = setInterval(() => this._backgroundPurge(), this._purgeInterval);
			Nc.set(this._storageKey, o);
		}
		getInternalCache() {
			let e = Date.now(), t = this._readFromStorage(), n = {};
			for (let [r, i] of Object.entries(t)) i.exp > e && (n[r] = i.t);
			return Object.assign(n, this._writeBuffer), n;
		}
		write(e, t) {
			this._writeBuffer[e] = t, this._scheduleFlush();
		}
		purge(e) {
			let t = this._readFromStorage();
			for (let n of e) delete t[n];
			this._writeRaw(JSON.stringify(t));
		}
		_scheduleFlush() {
			this._flushTimer ||= setTimeout(() => {
				this._flushTimer = null, this._flush();
			}, Oc);
		}
		_flush() {
			if (Object.keys(this._writeBuffer).length !== 0) {
				try {
					let e = this._readFromStorage(), t = Date.now();
					this._estimatedSize > this._maxSize && this._purgeCache(e, t);
					let n = t + this._ttl;
					for (let [t, r] of Object.entries(this._writeBuffer)) e[t] = {
						t: r,
						exp: n
					};
					this._writeRaw(JSON.stringify(e));
				} catch {}
				this._writeBuffer = {};
			}
		}
		_purgeCache(e, t) {
			let n = Object.keys(e);
			if (n.length === 0) return;
			let r = this._estimatedSize / n.length;
			Tc(e, t);
			let i = this._maxSize * Mc, a = Math.floor(i / r), o = Object.entries(e);
			if (o.length > a) {
				o.sort((e, t) => e[1].exp - t[1].exp);
				let t = o.length - a;
				for (let n = 0; n < t; n++) delete e[o[n][0]];
			}
		}
		_backgroundPurge() {
			try {
				let e = localStorage.getItem(this._purgeTimestampKey), t = e ? parseInt(e, 10) : 0, n = Date.now();
				if (n - t < this._purgeInterval) return;
				let r = this._readFromStorage(), i = Object.keys(r).length;
				Tc(r, n), Object.keys(r).length < i && this._writeRaw(JSON.stringify(r)), localStorage.setItem(this._purgeTimestampKey, String(n));
			} catch {}
		}
		_readFromStorage() {
			try {
				let e = localStorage.getItem(this._storageKey);
				return e ? (this._estimatedSize = e.length, JSON.parse(e)) : (this._estimatedSize = 0, {});
			} catch {
				return this._estimatedSize = 0, {};
			}
		}
		initStorage(e) {
			try {
				let t = this._readFromStorage(), n = Date.now() + this._ttl;
				for (let [r, i] of Object.entries(e)) t[r] = {
					t: i,
					exp: n
				};
				this._writeRaw(JSON.stringify(t));
			} catch {}
		}
		_writeRaw(e) {
			try {
				localStorage.setItem(this._storageKey, e), this._estimatedSize = e.length;
			} catch {}
		}
	};
})), Ic, Lc = class extends _o {
	constructor(e) {
		let { htmlTagOptions: t, ...n } = e, r = {}, i = ya(), a = !!e.loadTranslations && i.isDevHotReloadEnabled(), o = i.getProjectId(), s = a ? Rc(e.loadTranslations, o, r) : e.loadTranslations;
		super({
			...n,
			loadTranslations: s
		}), this._devHotReloadJsx = !1, this._devHotReloadJsx = a, a && (this.onTranslationsCacheMiss = ({ locale: e, hash: t, translation: n }) => {
			zc(r, {
				locale: e,
				projectId: o
			}).then((e) => e.write(t, n));
		});
	}
	isDevHotReloadJsx() {
		return this._devHotReloadJsx;
	}
};
function Rc(e, t, n) {
	return async (r) => (await zc(n, {
		locale: r,
		projectId: t,
		init: await e(r)
	})).getInternalCache();
}
function zc(e, t) {
	return e[t.locale] ||= Bc().then(({ LocalStorageTranslationCache: e }) => new e(t));
}
function Bc() {
	return Ic ??= Promise.resolve().then(() => (Fc(), wc));
}
function Vc({ cookieName: e }) {
	if (typeof document < "u") return La(document.cookie, e);
}
function Hc({ cookieName: e, value: t }) {
	typeof document < "u" && (document.cookie = `${e}=${t};path=/`);
}
function Uc(e) {
	let t = [], n = Vc({ cookieName: e });
	n && t.push(n);
	let r = navigator?.languages || [];
	return t.push(...r), t;
}
var Wc = class {
	constructor(e) {
		this.getLocale = () => Gc(this.customGetLocale), this.setLocale = (e) => {
			this.updateLocale(e), Hc({
				cookieName: To,
				value: "true"
			}), this.reload();
		}, this.getRegion = () => Vc({ cookieName: ko().getRegionCookieName() }) || this.customGetRegion?.(), this.setRegion = (e) => {
			this.updateRegion(e), this.reload();
		}, this.getEnableI18n = () => {
			let e = Vc({ cookieName: ko().getEnableI18nCookieName() });
			return e === void 0 ? this.customGetEnableI18n?.() ?? !0 : e === "true";
		}, this.setEnableI18n = (e) => {
			this.updateEnableI18n(e), this.reload();
		}, this.updateLocale = (e) => {
			let t = ko();
			Hc({
				cookieName: t.getLocaleCookieName(),
				value: t.resolveSupportedLocale(e)
			});
		}, this.updateRegion = (e) => {
			Hc({
				cookieName: ko().getRegionCookieName(),
				value: e ?? ""
			});
		}, this.updateEnableI18n = (e) => {
			Hc({
				cookieName: ko().getEnableI18nCookieName(),
				value: e ? "true" : "false"
			});
		}, this.reload = () => {
			let e = {
				locale: this.getLocale(),
				region: this.getRegion(),
				enableI18n: this.getEnableI18n()
			};
			this.customReload(e);
		};
		let t = ko();
		this.customReload = e._reload ?? (() => typeof window < "u" ? window.location.reload() : void 0), this.customGetLocale = e._getLocale, this.customGetRegion = e._getRegion, this.customGetEnableI18n = e._getEnableI18n, Hc({
			cookieName: t.getLocaleCookieName(),
			value: t.resolveSupportedLocale(e.locale)
		}), e.region !== void 0 && Hc({
			cookieName: t.getRegionCookieName(),
			value: e.region
		}), this.updateEnableI18n(e.enableI18n ?? !0);
	}
};
function Gc(e) {
	let t = ko(), n = Uc(t.getLocaleCookieName());
	return e && n.push(e()), t.resolveSupportedLocale(n);
}
function Kc(e) {
	let t = e.trim();
	return t ? /[.!?)]$/.test(t) ? t : `${t}.` : "";
}
function qc(e) {
	let t = e.trim(), n = t.length;
	for (; n > 0;) {
		let e = t[n - 1];
		if (e !== "." && e !== "!" && e !== "?") break;
		--n;
	}
	return t.slice(0, n);
}
function Jc(e) {
	if (!e) return "";
	let t = Array.isArray(e) ? e.join(", ") : e;
	return t.trim() ? Kc(`Details: ${t}`) : "";
}
function Yc({ source: e, severity: t, whatHappened: n, reassurance: r, why: i, fix: a, wayOut: o, details: s, docsUrl: c }) {
	let l = e ? t ? `${e} ${t}:` : `${e}:` : t ? `${t}:` : "", u = i ? `${qc(n)} because ${qc(i)}` : n, d = !!a && !!o && /^[a-z]/.test(qc(o)), f = [
		u,
		r,
		d ? `${qc(a)}, or ${qc(o)}` : a,
		d ? void 0 : o,
		Jc(s)
	].filter((e) => !!e).map(Kc);
	c && f.push(`Learn more: ${c}`);
	let p = f.join(" ");
	return l ? `${l} ${p}` : p;
}
var Xc = Yc({
	source: "gt-react",
	severity: "Error",
	whatHappened: "Cannot read GT runtime context before it has been initialized",
	why: "the internal ConditionStore singleton is unavailable",
	fix: "Call initializeGT() (or initializeGTSPA() in SPA apps) before rendering and add a <GTProvider> at the root of your component tree."
}), { setConditionStore: Zc, isConditionStoreInitialized: Qc } = ja(Xc), { getConditionStore: $c, setConditionStore: el, isConditionStoreInitialized: tl } = ja(Xc);
function nl(e) {
	let t = rl(e), n = il(e), r = al(e);
	if (tl()) {
		let e = $c();
		return e.updateLocale(t), n !== void 0 && e.updateRegion(n), e.updateEnableI18n(r), e;
	}
	let i = new Wc({
		...e,
		locale: t,
		region: n,
		enableI18n: r
	});
	return el(i), i;
}
function rl({ _getLocale: e, locale: t }) {
	let n = ko(), r = [];
	return t && r.push(...Array.isArray(t) ? t : [t]), e && r.push(e()), r.push(...Uc(n.getLocaleCookieName())), n.resolveSupportedLocale(r);
}
function il({ _getRegion: e, region: t }) {
	return Vc({ cookieName: ko().getRegionCookieName() }) || e?.() || t;
}
function al({ enableI18n: e, _getEnableI18n: t }) {
	if (e !== void 0) return e;
	let n = Vc({ cookieName: ko().getEnableI18nCookieName() });
	return n === void 0 ? t?.() ?? !0 : n === "true";
}
function ol(e) {
	let t = sl();
	return {
		...e,
		projectId: e.projectId || t.projectId,
		devApiKey: e.devApiKey || t.devApiKey
	};
}
function sl() {
	return {
		projectId: cl(() => void 0) || ll(),
		devApiKey: oa() === "development" ? cl(() => void 0) || ul() : void 0
	};
}
function cl(e) {
	try {
		return dl(e());
	} catch {
		return;
	}
}
function ll() {
	try {
		return dl(process.env.VITE_GT_PROJECT_ID);
	} catch {
		return;
	}
}
function ul() {
	try {
		return dl(process.env.VITE_GT_DEV_API_KEY);
	} catch {
		return;
	}
}
function dl(e) {
	return e || void 0;
}
async function fl(e) {
	let t = ol(e);
	jo(t, "SPA"), Co(new Lc(t)), nl(t), ns(new ds()), await wo(Po().getLocale());
}
function pl(e) {
	let t = ko(), { locale: r, region: i } = e, a = e.enableI18n ?? !0, o = h((t) => {
		e._reload ? e._reload(t) : typeof window < "u" && window.location.reload();
	}, [e._reload]), s = h((e) => {
		let n = t.resolveSupportedLocale(e);
		Hc({
			cookieName: t.getLocaleCookieName(),
			value: n
		}), Hc({
			cookieName: To,
			value: "true"
		}), o({
			locale: n,
			region: i,
			enableI18n: a
		});
	}, [
		t,
		i,
		a,
		o
	]), c = h((e) => {
		Hc({
			cookieName: t.getRegionCookieName(),
			value: e ?? ""
		}), o({
			locale: r,
			region: e,
			enableI18n: a
		});
	}, [
		t,
		r,
		a,
		o
	]), l = h((e) => {
		Hc({
			cookieName: t.getEnableI18nCookieName(),
			value: e ? "true" : "false"
		}), o({
			locale: r,
			region: i,
			enableI18n: e
		});
	}, [
		t,
		r,
		i,
		o
	]);
	v(() => {
		Hc({
			cookieName: t.getLocaleCookieName(),
			value: r
		}), i !== void 0 && Hc({
			cookieName: t.getRegionCookieName(),
			value: i
		}), Hc({
			cookieName: t.getEnableI18nCookieName(),
			value: a ? "true" : "false"
		});
	}, [
		t,
		r,
		i,
		a,
		e.translations
	]);
	let u = ml();
	return /* @__PURE__ */ n(Cc, {
		...e,
		locale: r,
		region: i,
		enableI18n: a,
		setLocale: s,
		setRegion: c,
		setEnableI18n: l,
		i18nStore: u
	});
}
function ml() {
	let e = S(null);
	return e.current ??= new ds(), e.current;
}
// ../../apps/web/src/atum/lucide-phosphor.tsx
function hl(t, i, a = !1) {
	let o = d((o, s) => {
		let c = e(15), l, u, d, f;
		if (c[0] !== o) {
			let { size: e, strokeWidth: t, absoluteStrokeWidth: n, style: r, children: i, ...a } = o;
			f = e, d = r, l = i, u = a, c[0] = o, c[1] = l, c[2] = u, c[3] = d, c[4] = f;
		} else l = c[1], u = c[2], d = c[3], f = c[4];
		let p = f === void 0 ? 24 : f, m = t === "LoaderCircle" ? "ak-spinner " + (u.className ?? "") : u.className, h;
		c[5] === d ? h = c[6] : (h = {
			...d,
			minWidth: 16,
			minHeight: 16
		}, c[5] = d, c[6] = h);
		let g;
		c[7] === Symbol.for("react.memo_cache_sentinel") ? (g = /* @__PURE__ */ n("g", {
			transform: a ? "translate(256 0) scale(-1 1)" : void 0,
			children: i.map(xl)
		}), c[7] = g) : g = c[7];
		let _;
		return c[8] !== l || c[9] !== u || c[10] !== s || c[11] !== p || c[12] !== m || c[13] !== h ? (_ = /* @__PURE__ */ r("svg", {
			ref: s,
			width: p,
			height: p,
			viewBox: "0 0 256 256",
			fill: "currentColor",
			"aria-hidden": "true",
			...u,
			className: m,
			style: h,
			children: [g, l]
		}), c[8] = l, c[9] = u, c[10] = s, c[11] = p, c[12] = m, c[13] = h, c[14] = _) : _ = c[14], _;
	});
	return o.displayName = t, o;
}
var gl = hl("Check", ["M228.24,76.24l-128,128a6,6,0,0,1-8.48,0l-56-56a6,6,0,0,1,8.48-8.48L96,191.51,219.76,67.76a6,6,0,0,1,8.48,8.48Z"], !1), _l = hl("ChevronsUpDown", ["M180.24,171.76a6,6,0,0,1,0,8.48l-48,48a6,6,0,0,1-8.48,0l-48-48a6,6,0,0,1,8.48-8.48L128,215.51l43.76-43.75A6,6,0,0,1,180.24,171.76Zm-96-87.52L128,40.49l43.76,43.75a6,6,0,0,0,8.48-8.48l-48-48a6,6,0,0,0-8.48,0l-48,48a6,6,0,0,0,8.48,8.48Z"], !1), vl = hl("Search", ["M228.24,219.76l-51.38-51.38a86.15,86.15,0,1,0-8.48,8.48l51.38,51.38a6,6,0,0,0,8.48-8.48ZM38,112a74,74,0,1,1,74,74A74.09,74.09,0,0,1,38,112Z"], !1), yl = hl("Star", ["M237.28,97.87A14.18,14.18,0,0,0,224.76,88l-60.25-4.87-23.22-56.2a14.37,14.37,0,0,0-26.58,0L91.49,83.11,31.24,88a14.18,14.18,0,0,0-12.52,9.89A14.43,14.43,0,0,0,23,113.32L69,152.93l-14,59.25a14.4,14.4,0,0,0,5.59,15,14.1,14.1,0,0,0,15.91.6L128,196.12l51.58,31.71a14.1,14.1,0,0,0,15.91-.6,14.4,14.4,0,0,0,5.59-15l-14-59.25L233,113.32A14.43,14.43,0,0,0,237.28,97.87Zm-12.14,6.37-48.69,42a6,6,0,0,0-1.92,5.92l14.88,62.79a2.35,2.35,0,0,1-.95,2.57,2.24,2.24,0,0,1-2.6.1L131.14,184a6,6,0,0,0-6.28,0L70.14,217.61a2.24,2.24,0,0,1-2.6-.1,2.35,2.35,0,0,1-1-2.57l14.88-62.79a6,6,0,0,0-1.92-5.92l-48.69-42a2.37,2.37,0,0,1-.73-2.65,2.28,2.28,0,0,1,2.07-1.65l63.92-5.16a6,6,0,0,0,5.06-3.69l24.63-59.6a2.35,2.35,0,0,1,4.38,0l24.63,59.6a6,6,0,0,0,5.06,3.69l63.92,5.16a2.28,2.28,0,0,1,2.07,1.65A2.37,2.37,0,0,1,225.14,104.24Z"], !1), bl = hl("X", ["M204.24,195.76a6,6,0,1,1-8.48,8.48L128,136.49,60.24,204.24a6,6,0,0,1-8.48-8.48L119.51,128,51.76,60.24a6,6,0,0,1,8.48-8.48L128,119.51l67.76-67.75a6,6,0,0,1,8.48,8.48L136.49,128Z"], !1);
function xl(e) {
	return /* @__PURE__ */ n("path", { d: e }, e);
}
// ../../node_modules/.pnpm/@base-ui+utils@0.5.0_@types+react@19.3.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/utils/useRefWithInit.mjs
var Sl = {};
function Cl(e, t) {
	let n = i.useRef(Sl);
	return n.current === Sl && (n.current = e(t)), n;
}
// ../../node_modules/.pnpm/@base-ui+utils@0.5.0_@types+react@19.3.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/utils/fastHooks.mjs
var wl = [], Tl = void 0;
function El() {
	return Tl;
}
function Dl(e) {
	wl.push(e);
}
function Ol(e) {
	let t = (t, n) => {
		let r = Cl(Al).current, i;
		try {
			Tl = r;
			for (let e of wl) e.before(r);
			i = e(t, n);
			for (let e of wl) e.after(r);
			r.didInitialize = !0;
		} finally {
			Tl = void 0;
		}
		return i;
	};
	return t.displayName = e.displayName || e.name, t;
}
function kl(e) {
	return /*#__PURE__*/ i.forwardRef(Ol(e));
}
function Al() {
	return { didInitialize: !1 };
}
// ../../node_modules/.pnpm/@base-ui+utils@0.5.0_@types+react@19.3.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/utils/empty.mjs
function jl() {}
var Ml = Object.freeze([]), Nl = Object.freeze({}), I = typeof document < "u" ? i.useLayoutEffect : () => {};
// ../../node_modules/.pnpm/@base-ui+utils@0.5.0_@types+react@19.3.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/utils/formatErrorMessage.mjs
function Pl(e, t) {
	return function(n, ...r) {
		let i = new URL(e);
		return i.searchParams.set("code", n.toString()), r.forEach((e) => i.searchParams.append("args[]", e)), `${t} error #${n}; visit ${i} for the full message.`;
	};
}
var Fl = Pl("https://base-ui.com/production-error", "Base UI"), Il = /*#__PURE__*/ i.createContext(void 0);
function Ll(e) {
	let t = i.useContext(Il);
	if (t === void 0 && !e) throw Error(Fl(72));
	return t;
}
// ../../node_modules/.pnpm/@base-ui+utils@0.5.0_@types+react@19.3.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/utils/useOnMount.mjs
function Rl(e) {
	i.useEffect(e, Ml);
}
// ../../node_modules/.pnpm/@base-ui+utils@0.5.0_@types+react@19.3.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/utils/useTimeout.mjs
var zl = 0, Bl = class e {
	static create() {
		return new e();
	}
	currentId = zl;
	start(e, t) {
		this.clear(), this.currentId = setTimeout(() => {
			this.currentId = zl, t();
		}, e);
	}
	isStarted() {
		return this.currentId !== zl;
	}
	clear = () => {
		this.currentId !== zl && (clearTimeout(this.currentId), this.currentId = zl);
	};
	disposeEffect = () => this.clear;
};
function Vl() {
	let e = Cl(Bl.create).current;
	return Rl(e.disposeEffect), e;
}
// ../../node_modules/.pnpm/@base-ui+utils@0.5.0_@types+react@19.3.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/utils/platform/shared.mjs
function Hl() {
	return typeof navigator > "u" ? {
		userAgent: "",
		platform: "",
		maxTouchPoints: 0
	} : {
		userAgent: navigator.userAgent,
		platform: navigator.platform ?? "",
		maxTouchPoints: navigator.maxTouchPoints ?? 0
	};
}
var { userAgent: Ul, platform: Wl, maxTouchPoints: Gl } = Hl(), Kl = Ul.toLowerCase(), ql = Wl.toLowerCase(), Jl = /^i(os$|p)/.test(ql) || ql === "macintel" && Gl > 1, Yl = "android", Xl = ql === Yl || Kl.includes(Yl), Zl = !Jl && ql.startsWith("mac");
ql.startsWith("win"), !Xl && /^(linux|chrome os)/.test(ql);
// ../../node_modules/.pnpm/@base-ui+utils@0.5.0_@types+react@19.3.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/utils/platform/engine.mjs
var Ql = typeof CSS < "u" && !!CSS.supports?.("-webkit-backdrop-filter:none"), $l = !Ql && Kl.includes("firefox");
!Ql && Kl.includes("chrom");
// ../../node_modules/.pnpm/@base-ui+utils@0.5.0_@types+react@19.3.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/utils/platform/env.mjs
var eu = /jsdom|happydom/.test(Kl);
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/floating-ui-react/utils/event.mjs
function tu(e) {
	e.preventDefault(), e.stopPropagation();
}
function nu(e) {
	return "nativeEvent" in e;
}
function ru(e) {
	return e.pointerType === "" && e.isTrusted ? !0 : Xl && e.pointerType ? e.type === "click" && e.buttons === 1 : e.detail === 0 && !e.pointerType;
}
function iu(e) {
	return eu ? !1 : !Xl && e.width === 0 && e.height === 0 || e.type === "pointerdown" && e.width === 1 && e.height === 1 && e.pressure === 0 && e.detail === 0 && e.pointerType === "mouse" && (Xl || e.buttons === 0) || e.width < 1 && e.height < 1 && e.pressure === 0 && e.detail === 0 && e.pointerType === "touch";
}
function au(e, t) {
	let n = ["mouse", "pen"];
	return t || n.push("", void 0), n.includes(e);
}
function ou(e) {
	let t = e.type;
	return t === "click" || t === "mousedown" || t === "keydown" || t === "keyup";
}
// ../../node_modules/.pnpm/@floating-ui+utils@0.2.12/node_modules/@floating-ui/utils/dist/floating-ui.utils.dom.mjs
function su() {
	return typeof window < "u";
}
function cu(e) {
	return du(e) ? (e.nodeName || "").toLowerCase() : "#document";
}
function lu(e) {
	var t;
	return (e == null || (t = e.ownerDocument) == null ? void 0 : t.defaultView) || window;
}
function uu(e) {
	return ((du(e) ? e.ownerDocument : e.document) || window.document)?.documentElement;
}
function du(e) {
	return su() ? e instanceof Node || e instanceof lu(e).Node : !1;
}
function fu(e) {
	return su() ? e instanceof Element || e instanceof lu(e).Element : !1;
}
function pu(e) {
	return su() ? e instanceof HTMLElement || e instanceof lu(e).HTMLElement : !1;
}
function mu(e) {
	return !su() || typeof ShadowRoot > "u" ? !1 : e instanceof ShadowRoot || e instanceof lu(e).ShadowRoot;
}
function hu(e) {
	let { overflow: t, overflowX: n, overflowY: r, display: i } = Eu(e);
	return /auto|scroll|overlay|hidden|clip/.test(t + r + n) && i !== "inline" && i !== "contents";
}
function gu(e) {
	return /^(table|td|th)$/.test(cu(e));
}
function _u(e) {
	try {
		if (e.matches(":popover-open")) return !0;
	} catch {}
	try {
		return e.matches(":modal");
	} catch {
		return !1;
	}
}
var vu = /transform|translate|scale|rotate|perspective|filter/, yu = /paint|layout|strict|content/, bu = (e) => !!e && e !== "none", xu;
function Su(e) {
	let t = fu(e) ? Eu(e) : e;
	return bu(t.transform) || bu(t.translate) || bu(t.scale) || bu(t.rotate) || bu(t.perspective) || !wu() && (bu(t.backdropFilter) || bu(t.filter)) || vu.test(t.willChange || "") || yu.test(t.contain || "");
}
function Cu(e) {
	let t = Ou(e);
	for (; pu(t) && !Tu(t);) {
		if (Su(t)) return t;
		if (_u(t)) return null;
		t = Ou(t);
	}
	return null;
}
function wu() {
	return xu ??= typeof CSS < "u" && CSS.supports && CSS.supports("-webkit-backdrop-filter", "none"), xu;
}
function Tu(e) {
	return /^(html|body|#document)$/.test(cu(e));
}
function Eu(e) {
	return lu(e).getComputedStyle(e);
}
function Du(e) {
	return fu(e) ? {
		scrollLeft: e.scrollLeft,
		scrollTop: e.scrollTop
	} : {
		scrollLeft: e.scrollX,
		scrollTop: e.scrollY
	};
}
function Ou(e) {
	if (cu(e) === "html") return e;
	let t = e.assignedSlot || e.parentNode || mu(e) && e.host || uu(e);
	return mu(t) ? t.host : t;
}
function ku(e) {
	let t = Ou(e);
	return Tu(t) ? (e.ownerDocument || e).body : pu(t) && hu(t) ? t : ku(t);
}
function Au(e, t, n) {
	t === void 0 && (t = []), n === void 0 && (n = !0);
	let r = ku(e), i = r === e.ownerDocument?.body, a = lu(r);
	if (i) {
		let e = ju(a);
		return t.concat(a, a.visualViewport || [], hu(r) ? r : [], e && n ? Au(e) : []);
	}
	return t.concat(r, Au(r, [], n));
}
function ju(e) {
	return e.parent && Object.getPrototypeOf(e.parent) ? e.frameElement : null;
}
// ../../node_modules/.pnpm/@base-ui+utils@0.5.0_@types+react@19.3.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/utils/shadowDom.mjs
function Mu(e) {
	let t = e.activeElement;
	for (; t?.shadowRoot?.activeElement != null;) t = t.shadowRoot.activeElement;
	return t;
}
function Nu(e, t) {
	if (!e || !t) return !1;
	let n = t.getRootNode?.();
	if (e.contains(t)) return !0;
	if (n && mu(n)) {
		let n = t;
		for (; n;) {
			if (e === n) return !0;
			n = n.parentNode || n.host;
		}
	}
	return !1;
}
function Pu(e, t) {
	let n = e;
	for (; n;) {
		if (fu(n) && n.matches(t)) return n;
		n = n.assignedSlot ?? n.parentNode ?? (mu(n) ? n.host : null);
	}
	return null;
}
function Fu(e) {
	return "composedPath" in e ? e.composedPath()[0] ?? e.target : e.target;
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/floating-ui-react/utils/constants.mjs
var Iu = "data-base-ui-focusable", Lu = "input:not([type='hidden']):not([disabled]),[contenteditable]:not([contenteditable='false']),textarea:not([disabled])", Ru = "ArrowLeft", zu = "ArrowRight", Bu = "ArrowUp", Vu = "ArrowDown", Hu = "data-starting-style", Uu = "data-ending-style", Wu = { [Hu]: "" }, Gu = { [Uu]: "" }, Ku = { transitionStatus(e) {
	return e === "starting" ? Wu : e === "ending" ? Gu : null;
} }, qu = "data-open", Ju = "data-closed", Yu = "data-anchor-hidden", Xu = "data-popup-open", Zu = "data-pressed", Qu = { [Xu]: "" }, $u = {
	[Xu]: "",
	[Zu]: ""
}, ed = { [qu]: "" }, td = { [Ju]: "" }, nd = { [Yu]: "" }, rd = { open(e) {
	return e ? Qu : null;
} }, id = { open(e) {
	return e ? $u : null;
} }, ad = {
	open(e) {
		return e ? ed : td;
	},
	anchorHidden(e) {
		return e ? nd : null;
	}
}, od = {
	...ad,
	...Ku
}, sd = "data-trigger-disabled";
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/floating-ui-react/utils/element.mjs
function cd(e, t) {
	if (!fu(e)) return !1;
	let n = e;
	if (t.hasElement(n)) return !n.hasAttribute(sd);
	for (let [, e] of t.entries()) if (Nu(e, n)) return !e.hasAttribute(sd);
	return !1;
}
function ld(e, t) {
	if (t == null) return !1;
	if ("composedPath" in e) return e.composedPath().includes(t);
	let n = e;
	return n.target != null && t.contains(n.target);
}
function ud(e) {
	return e.matches("html,body");
}
function dd(e) {
	return pu(e) && e.matches("input:not([type='hidden']):not([disabled]),[contenteditable]:not([contenteditable='false']),textarea:not([disabled])");
}
function fd(e) {
	return Pu(e, `button,a[href],[role="button"],select,[tabindex]:not([tabindex="-1"]),${Lu}`) != null;
}
function pd(e) {
	return e ? e.getAttribute("role") === "combobox" && dd(e) : !1;
}
function md(e) {
	if (!e || eu) return !0;
	try {
		return e.matches(":focus-visible");
	} catch {
		return !0;
	}
}
function hd(e) {
	return e ? e.hasAttribute("data-base-ui-focusable") ? e : e.querySelector("[data-base-ui-focusable]") || e : null;
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/floating-ui-react/hooks/useHoverShared.mjs
function gd(e, t) {
	return t != null && !au(t) ? 0 : typeof e == "function" ? e() : e;
}
function _d(e, t, n) {
	let r = gd(e, n);
	return typeof r == "number" ? r : r?.[t];
}
function vd(e) {
	return typeof e == "function" ? e() : e;
}
function yd(e, t) {
	return t || e === "click" || e === "mousedown";
}
function bd(e) {
	return e?.includes("mouse") && e !== "mousedown";
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/internals/createBaseUIEventDetails.mjs
function xd(e, t, n, r) {
	let i = !1, a = !1, o = r ?? Nl;
	return {
		reason: e,
		event: t ?? new Event("base-ui"),
		cancel() {
			i = !0;
		},
		allowPropagation() {
			a = !0;
		},
		get isCanceled() {
			return i;
		},
		get isPropagationAllowed() {
			return a;
		},
		trigger: n,
		...o
	};
}
function Sd(e, t, n) {
	let r = n ?? Nl;
	return {
		reason: e,
		event: t ?? new Event("base-ui"),
		...r
	};
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/internals/reason-parts.mjs
var Cd = "none", wd = "trigger-press", Td = "trigger-hover", Ed = "trigger-focus", Dd = "outside-press", Od = "item-press", kd = "close-press", Ad = "clear-press", jd = "input-change", Md = "input-clear", Nd = "input-press", Pd = "focus-out", Fd = "escape-key", Id = "list-navigation", Ld = "keyboard", Rd = "pointer", zd = "cancel-open", Bd = "disabled", Vd = "imperative-action", Hd = /*#__PURE__*/ i.createContext({
	hasProvider: !1,
	timeoutMs: 0,
	delayRef: { current: 0 },
	initialDelayRef: { current: 0 },
	timeout: new Bl(),
	currentIdRef: { current: null },
	currentContextRef: { current: null }
});
function Ud(e, t) {
	e.current = t.current;
}
function Wd(e, t = { open: !1 }) {
	let { open: n } = t, r = e.useState("floatingId"), { currentIdRef: a, delayRef: o, timeoutMs: s, initialDelayRef: c, currentContextRef: l, hasProvider: u, timeout: d } = i.useContext(Hd), [f, p] = i.useState(!1), m = i.useRef(n);
	return I(() => {
		m.current = n;
	}, [n]), I(() => {
		function t() {
			l.current?.setIsInstantPhase(!1), a.current = null, l.current = null, o.current = c.current, d.clear();
		}
		if (a.current && !n && a.current === r) {
			if (p(!1), s) {
				let n = r;
				return d.start(s, () => {
					e.select("open") || a.current && a.current !== n || t();
				}), () => {
					(m.current || a.current !== n) && d.clear();
				};
			}
			t();
		}
	}, [
		n,
		r,
		a,
		o,
		s,
		c,
		l,
		d,
		e
	]), I(() => {
		if (!n) return;
		let t = l.current, i = a.current;
		d.clear(), l.current = {
			onOpenChange: e.setOpen,
			setIsInstantPhase: p
		}, a.current = r, o.current = {
			open: 0,
			close: _d(c.current, "close")
		}, i !== null && i !== r ? (p(!0), t?.setIsInstantPhase(!0), t?.onOpenChange(!1, xd(Cd))) : (p(!1), t?.setIsInstantPhase(!1));
	}, [
		n,
		r,
		e,
		a,
		o,
		c,
		l,
		d
	]), I(() => () => {
		if (a.current === r) {
			if (l.current = null, !m.current) return;
			a.current = null, Ud(o, c), d.clear();
		}
	}, [
		l,
		a,
		o,
		r,
		c,
		d
	]), i.useMemo(() => ({
		activeIdRef: a,
		hasProvider: u,
		delayRef: o,
		isInstantPhase: f
	}), [
		a,
		u,
		o,
		f
	]);
}
// ../../node_modules/.pnpm/@base-ui+utils@0.5.0_@types+react@19.3.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/utils/addEventListener.mjs
function Gd(e, t, n, r) {
	return e.addEventListener(t, n, r), () => {
		e.removeEventListener(t, n, r);
	};
}
// ../../node_modules/.pnpm/@base-ui+utils@0.5.0_@types+react@19.3.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/utils/mergeCleanups.mjs
function Kd(...e) {
	return () => {
		for (let t = 0; t < e.length; t += 1) {
			let n = e[t];
			n && n();
		}
	};
}
// ../../node_modules/.pnpm/@base-ui+utils@0.5.0_@types+react@19.3.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/utils/useMergedRefs.mjs
function qd(e, t, n, r) {
	let i = Cl(Yd).current;
	return Xd(i, e, t, n, r) && Qd(i, [
		e,
		t,
		n,
		r
	]), i.callback;
}
function Jd(e) {
	let t = Cl(Yd).current;
	return Zd(t, e) && Qd(t, e), t.callback;
}
function Yd() {
	return {
		callback: null,
		cleanup: null,
		refs: []
	};
}
function Xd(e, t, n, r, i) {
	return e.refs[0] !== t || e.refs[1] !== n || e.refs[2] !== r || e.refs[3] !== i;
}
function Zd(e, t) {
	return e.refs.length !== t.length || e.refs.some((e, n) => e !== t[n]);
}
function Qd(e, t) {
	e.refs = t, e.callback = t.every((e) => e == null) ? null : (n) => {
		if (e.cleanup &&= (e.cleanup(), null), n != null) {
			let r = Array(t.length).fill(null);
			for (let e = 0; e < t.length; e += 1) {
				let i = t[e];
				if (i != null) switch (typeof i) {
					case "function": {
						let t = i(n);
						typeof t == "function" && (r[e] = t);
						break;
					}
					case "object": i.current = n;
				}
			}
			e.cleanup = () => {
				for (let e = 0; e < t.length; e += 1) {
					let n = t[e];
					if (n != null) switch (typeof n) {
						case "function": {
							let t = r[e];
							typeof t == "function" ? t() : n(null);
							break;
						}
						case "object": n.current = null;
					}
				}
			};
		}
	};
}
// ../../node_modules/.pnpm/@base-ui+utils@0.5.0_@types+react@19.3.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/utils/useValueAsRef.mjs
function $d(e) {
	let t = Cl(ef, e).current;
	return t.next = e, I(t.effect), t;
}
function ef(e) {
	let t = {
		current: e,
		next: e,
		effect: () => {
			t.current = t.next;
		}
	};
	return t;
}
// ../../node_modules/.pnpm/@base-ui+utils@0.5.0_@types+react@19.3.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/utils/safeReact.mjs
var tf = { ...i }, nf = tf.useInsertionEffect, rf = nf && nf !== tf.useLayoutEffect ? nf : (e) => e();
function L(e) {
	let t = Cl(af).current;
	return t.next = e, rf(t.effect), t.trampoline;
}
function af() {
	let e = {
		next: void 0,
		callback: of,
		trampoline: (...t) => e.callback?.(...t),
		effect: () => {
			e.callback = e.next;
		}
	};
	return e;
}
function of() {}
// ../../node_modules/.pnpm/@base-ui+utils@0.5.0_@types+react@19.3.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/utils/useAnimationFrame.mjs
var sf = null;
globalThis.requestAnimationFrame;
var cf = new class {
	callbacks = [];
	callbacksCount = 0;
	nextId = 1;
	startId = 1;
	isScheduled = !1;
	tick = (e) => {
		this.isScheduled = !1;
		let t = this.callbacks, n = this.callbacksCount;
		if (this.callbacks = [], this.callbacksCount = 0, this.startId = this.nextId, n > 0) for (let n = 0; n < t.length; n += 1) t[n]?.(e);
	};
	request(e) {
		let t = this.nextId;
		return this.nextId += 1, this.callbacks.push(e), this.callbacksCount += 1, this.isScheduled ||= (requestAnimationFrame(this.tick), !0), t;
	}
	cancel(e) {
		let t = e - this.startId;
		t < 0 || t >= this.callbacks.length || this.callbacks[t] !== null && (this.callbacks[t] = null, --this.callbacksCount);
	}
}(), lf = class e {
	static create() {
		return new e();
	}
	static request(e) {
		return cf.request(e);
	}
	static cancel(e) {
		return cf.cancel(e);
	}
	currentId = sf;
	request(e) {
		this.cancel(), this.currentId = cf.request(() => {
			this.currentId = sf, e();
		});
	}
	cancel = () => {
		this.currentId !== sf && (cf.cancel(this.currentId), this.currentId = sf);
	};
	disposeEffect = () => this.cancel;
};
function uf() {
	let e = Cl(lf.create).current;
	return Rl(e.disposeEffect), e;
}
// ../../node_modules/.pnpm/@base-ui+utils@0.5.0_@types+react@19.3.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/utils/owner.mjs
function df(e) {
	return e?.ownerDocument || document;
}
// ../../node_modules/.pnpm/@base-ui+utils@0.5.0_@types+react@19.3.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/utils/visuallyHidden.mjs
var ff = {
	clipPath: "inset(50%)",
	overflow: "hidden",
	whiteSpace: "nowrap",
	border: 0,
	padding: 0,
	width: 1,
	height: 1,
	margin: -1
}, pf = {
	...ff,
	position: "fixed",
	margin: 0,
	top: 0,
	left: 0
}, mf = {
	...ff,
	position: "absolute"
}, hf = Math.min, gf = Math.max, _f = Math.round, vf = Math.floor, yf = (e) => ({
	x: e,
	y: e
}), bf = {
	left: "right",
	right: "left",
	bottom: "top",
	top: "bottom"
};
function xf(e, t, n) {
	return gf(e, hf(t, n));
}
function Sf(e, t) {
	return typeof e == "function" ? e(t) : e;
}
function Cf(e) {
	return e.split("-")[0];
}
function wf(e) {
	return e.split("-")[1];
}
function Tf(e) {
	return e === "x" ? "y" : "x";
}
function Ef(e) {
	return e === "y" ? "height" : "width";
}
function Df(e) {
	let t = e[0];
	return t === "t" || t === "b" ? "y" : "x";
}
function Of(e) {
	return Tf(Df(e));
}
function kf(e, t, n) {
	n === void 0 && (n = !1);
	let r = wf(e), i = Of(e), a = Ef(i), o = i === "x" ? r === (n ? "end" : "start") ? "right" : "left" : r === "start" ? "bottom" : "top";
	return t.reference[a] > t.floating[a] && (o = Rf(o)), [o, Rf(o)];
}
function Af(e) {
	let t = Rf(e);
	return [
		jf(e),
		t,
		jf(t)
	];
}
function jf(e) {
	return e.includes("start") ? e.replace("start", "end") : e.replace("end", "start");
}
var Mf = ["left", "right"], Nf = ["right", "left"], Pf = ["top", "bottom"], Ff = ["bottom", "top"];
function If(e, t, n) {
	switch (e) {
		case "top":
		case "bottom": return n ? t ? Nf : Mf : t ? Mf : Nf;
		case "left":
		case "right": return t ? Pf : Ff;
		default: return [];
	}
}
function Lf(e, t, n, r) {
	let i = wf(e), a = If(Cf(e), n === "start", r);
	return i && (a = a.map((e) => e + "-" + i), t && (a = a.concat(a.map(jf)))), a;
}
function Rf(e) {
	let t = Cf(e);
	return bf[t] + e.slice(t.length);
}
function zf(e) {
	return {
		top: e.top ?? 0,
		right: e.right ?? 0,
		bottom: e.bottom ?? 0,
		left: e.left ?? 0
	};
}
function Bf(e) {
	return typeof e == "number" ? {
		top: e,
		right: e,
		bottom: e,
		left: e
	} : zf(e);
}
function Vf(e) {
	let { x: t, y: n, width: r, height: i } = e;
	return {
		width: r,
		height: i,
		top: n,
		left: t,
		right: t + r,
		bottom: n + i,
		x: t,
		y: n
	};
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/floating-ui-react/utils/composite.mjs
function Hf(e, t, n) {
	return Math.floor(e / t) !== n;
}
function Uf(e, t) {
	return t < 0 || t >= e.length;
}
function Wf(e, t) {
	return qf(e.current, { disabledIndices: t });
}
function Gf(e, t) {
	return qf(e.current, {
		decrement: !0,
		startingIndex: e.current.length,
		disabledIndices: t
	});
}
function Kf(e, t, n) {
	let { decrement: r, loopFocus: i, allowEscape: a, disabledIndices: o, minIndex: s, maxIndex: c } = n, l = () => qf(e, {
		startingIndex: t,
		decrement: r,
		disabledIndices: o
	}), u, d = !1;
	if (!i) u = r ? Math.max(s, l()) : Math.min(c, l());
	else if (r ? t <= s : t >= c) {
		let n = r ? -1 : e.length;
		a && t !== n ? u = -1 : (u = r ? c : s, d = !0);
	} else u = l();
	return {
		index: Uf(e, u) ? -1 : u,
		wrapped: d
	};
}
function qf(e, { startingIndex: t = -1, decrement: n = !1, disabledIndices: r, amount: i = 1 } = {}) {
	let a = t;
	do
		a += n ? -i : i;
	while (a >= 0 && a <= e.length - 1 && Yf(e, a, r));
	return a;
}
function Jf(e, { event: t, orientation: n, loopFocus: r, onLoop: i, rtl: a, cols: o, disabledIndices: s, minIndex: c, maxIndex: l, prevIndex: u, stopEvent: d = !1 }) {
	let f = u, p;
	if (t.key === "ArrowUp" ? p = "up" : t.key === "ArrowDown" && (p = "down"), p) {
		let n = [], a = [], m = !1, h = 0;
		{
			let t = null, r = -1;
			e.forEach((e, i) => {
				if (e == null) return;
				h += 1;
				let o = Pu(e, "[role=\"row\"]");
				o && (m = !0), (o !== t || r === -1) && (t = o, r += 1, n[r] = []), n[r].push(i), a[i] = r;
			});
		}
		let g = !1, _ = 0;
		if (m) for (let e of n) {
			let t = e.length;
			t > _ && (_ = t), t !== o && (g = !0);
		}
		let v = g && h < e.length, y = _ || o, b = (o) => {
			if (!g || u === -1) return;
			let c = a[u];
			if (c == null) return;
			let l = n[c].indexOf(u), d = o === "up" ? -1 : 1;
			for (let o = c + d, f = 0; f < n.length; f += 1, o += d) {
				if (o < 0 || o >= n.length) {
					if (!r || v) return;
					if (o = o < 0 ? n.length - 1 : 0, i) {
						let e = Math.min(l, n[o].length - 1), r = i(t, u, n[o][e] ?? n[o][0]);
						o = a[r] ?? o;
					}
				}
				let c = n[o];
				for (let t = Math.min(l, c.length - 1); t >= 0; --t) {
					let n = c[t];
					if (!Yf(e, n, s)) return n;
				}
			}
		}, x = (t) => {
			if (!v || u === -1) return;
			let n = u % y, i = t === "up" ? -y : y, a = l - l % y, o = vf(l / y) + 1;
			for (let t = u - n + i, c = 0; c < o; c += 1, t += i) {
				if (t < 0 || t > l) {
					if (!r) return;
					t = t < 0 ? a : 0;
				}
				let i = Math.min(t + y - 1, l);
				for (let r = Math.min(t + n, i); r >= t; --r) if (!Yf(e, r, s)) return r;
			}
		};
		d && tu(t);
		let S = b(p) ?? x(p);
		if (S !== void 0) f = S;
		else if (u === -1) f = p === "up" ? l : c;
		else if (f = qf(e, {
			startingIndex: u,
			amount: y,
			decrement: p === "up",
			disabledIndices: s
		}), r) {
			if (p === "up" && (u - y < c || f < 0)) {
				let e = u % y, n = l % y, r = l - (n - e);
				f = n === e ? l : n > e ? r : r - y, i && (f = i(t, u, f));
			}
			p === "down" && u + y > l && (f = qf(e, {
				startingIndex: u % y - y,
				amount: y,
				disabledIndices: s
			}), i && (f = i(t, u, f)));
		}
		Uf(e, f) && (f = u);
	}
	if (n === "both") {
		let n = vf(u / o);
		t.key === (a ? "ArrowLeft" : "ArrowRight") && (d && tu(t), u % o === o - 1 ? r && (f = qf(e, {
			startingIndex: u - u % o - 1,
			disabledIndices: s
		}), i && (f = i(t, u, f))) : (f = qf(e, {
			startingIndex: u,
			disabledIndices: s
		}), r && Hf(f, o, n) && (f = qf(e, {
			startingIndex: u - u % o - 1,
			disabledIndices: s
		}), i && (f = i(t, u, f)))), Hf(f, o, n) && (f = u)), t.key === (a ? "ArrowRight" : "ArrowLeft") && (d && tu(t), u % o === 0 ? r && (f = qf(e, {
			startingIndex: u + (o - u % o),
			decrement: !0,
			disabledIndices: s
		}), i && (f = i(t, u, f))) : (f = qf(e, {
			startingIndex: u,
			decrement: !0,
			disabledIndices: s
		}), r && Hf(f, o, n) && (f = qf(e, {
			startingIndex: u + (o - u % o),
			decrement: !0,
			disabledIndices: s
		}), i && (f = i(t, u, f)))), Hf(f, o, n) && (f = u));
		let c = vf(l / o) === n;
		Uf(e, f) && (r && c ? (f = t.key === (a ? "ArrowRight" : "ArrowLeft") ? l : qf(e, {
			startingIndex: u - u % o - 1,
			disabledIndices: s
		}), i && (f = i(t, u, f))) : f = u);
	}
	return f;
}
function Yf(e, t, n) {
	if (typeof n == "function" ? n(t) : n?.includes(t) ?? !1) return !0;
	let r = e[t];
	return r ? !Zf(r) || r.matches(":disabled") ? !0 : !n && (r.hasAttribute("disabled") || r.getAttribute("aria-disabled") === "true") : !1;
}
function Xf(e) {
	return e.visibility === "hidden" || e.visibility === "collapse";
}
function Zf(e, t = e ? Eu(e) : null) {
	return !e || !e.isConnected || !t || Xf(t) ? !1 : typeof e.checkVisibility == "function" ? e.checkVisibility() : t.display !== "none" && t.display !== "contents";
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/floating-ui-react/utils/nodes.mjs
function Qf(e, t, n = !0) {
	return e.filter((e) => e.parentId === t).flatMap((t) => [...!n || t.context?.open ? [t] : [], ...Qf(e, t.id, n)]);
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/floating-ui-react/utils/createAttribute.mjs
function $f(e) {
	return `data-base-ui-${e}`;
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/floating-ui-react/utils/enqueueFocus.mjs
var ep = 0;
function tp(e, t = {}) {
	let { preventScroll: n = !1, sync: r = !1, shouldFocus: i } = t;
	cancelAnimationFrame(ep);
	function a() {
		(!i || i()) && e?.focus({ preventScroll: n });
	}
	if (r) return a(), jl;
	let o = requestAnimationFrame(a);
	return ep = o, () => {
		ep === o && (cancelAnimationFrame(o), ep = 0);
	};
}
// ../../node_modules/.pnpm/@base-ui+utils@0.5.0_@types+react@19.3.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/utils/useForcedRerendering.mjs
function np() {
	let [, e] = i.useState({});
	return i.useCallback(() => {
		e({});
	}, []);
}
// ../../node_modules/.pnpm/@base-ui+utils@0.5.0_@types+react@19.3.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/utils/useId.mjs
var rp = 0;
function ip(e, t = "mui") {
	let n = i.useRef(void 0), r = np(), a = e ?? n.current;
	return i.useEffect(() => {
		n.current ?? (rp += 1, n.current = `${t}-${rp}`, e ?? r());
	}, [
		e,
		t,
		r
	]), a;
}
var ap = tf.useId;
function op(e, t) {
	if (ap !== void 0) {
		let n = ap();
		return e ?? (t ? `${t}-${n}` : n);
	}
	return ip(e, t);
}
// ../../node_modules/.pnpm/@base-ui+utils@0.5.0_@types+react@19.3.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/utils/reactVersion.mjs
var sp = parseInt(i.version, 10);
function cp(e) {
	return sp >= e;
}
// ../../node_modules/.pnpm/@base-ui+utils@0.5.0_@types+react@19.3.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/utils/getReactElementRef.mjs
function lp(e) {
	if (!/*#__PURE__*/ i.isValidElement(e)) return null;
	let t = e, n = t.props;
	return (cp(19) ? n?.ref : t.ref) ?? null;
}
// ../../node_modules/.pnpm/@base-ui+utils@0.5.0_@types+react@19.3.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/utils/mergeObjects.mjs
function up(e, t) {
	if (e && !t) return e;
	if (!e && t) return t;
	if (e || t) return {
		...e,
		...t
	};
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/internals/getStateAttributesProps.mjs
function dp(e, t) {
	let n = {};
	for (let r in e) {
		let i = e[r];
		if (t?.hasOwnProperty(r)) {
			let e = t[r](i);
			e != null && Object.assign(n, e);
		} else i === !0 ? n[`data-${r.toLowerCase()}`] = "" : i && (n[`data-${r.toLowerCase()}`] = i.toString());
	}
	return n;
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/utils/resolveClassName.mjs
function fp(e, t) {
	return typeof e == "function" ? e(t) : e;
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/utils/resolveStyle.mjs
function pp(e, t) {
	return typeof e == "function" ? e(t) : e;
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/merge-props/mergeProps.mjs
var mp = {};
function hp(e, t, n, r, i) {
	if (!n && !r && !i && !e) return _p(t);
	let a = _p(e);
	return t && (a = vp(a, t)), n && (a = vp(a, n)), r && (a = vp(a, r)), i && (a = vp(a, i)), a;
}
function gp(e) {
	if (e.length === 0) return mp;
	if (e.length === 1) return _p(e[0]);
	let t = _p(e[0]);
	for (let n = 1; n < e.length; n += 1) t = vp(t, e[n]);
	return t;
}
function _p(e) {
	return Sp(e) ? { ...e(mp) } : yp(e);
}
function vp(e, t) {
	return Sp(t) ? t(e) : bp(e, t);
}
function yp(e) {
	let t = { ...e };
	for (let e in t) {
		let n = t[e];
		xp(e, n) && (t[e] = wp(n));
	}
	return t;
}
function bp(e, t) {
	if (!t) return e;
	for (let n in t) {
		let r = t[n];
		switch (n) {
			case "style":
				e[n] = up(e.style, r);
				break;
			case "className":
				e[n] = Ep(e.className, r);
				break;
			default: e[n] = xp(n, r) ? Cp(e[n], r) : r;
		}
	}
	return e;
}
function xp(e, t) {
	let n = e.charCodeAt(0), r = e.charCodeAt(1), i = e.charCodeAt(2);
	return n === 111 && r === 110 && i >= 65 && i <= 90 && (typeof t == "function" || t === void 0);
}
function Sp(e) {
	return typeof e == "function";
}
function Cp(e, t) {
	return t ? e ? (...n) => {
		let r = n[0];
		if (Dp(r)) {
			let i = r;
			Tp(i);
			let a = t(...n);
			return i.baseUIHandlerPrevented || e?.(...n), a;
		}
		let i = t(...n);
		return e?.(...n), i;
	} : wp(t) : e;
}
function wp(e) {
	return e && ((...t) => {
		let n = t[0];
		return Dp(n) && Tp(n), e(...t);
	});
}
function Tp(e) {
	return e.preventBaseUIHandler = () => {
		e.baseUIHandlerPrevented = !0;
	}, e;
}
function Ep(e, t) {
	return t ? e ? t + " " + e : t : e;
}
function Dp(e) {
	return typeof e == "object" && !!e && "nativeEvent" in e;
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/internals/useRenderElement.mjs
function Op(e, t, n = {}) {
	let r = t.render;
	n.enabled !== !1 && (r = Mp(r));
	let i = kp(t, n, r);
	if (n.enabled === !1) return null;
	let a = n.state ?? Nl;
	return Np(e, r, i, a);
}
function kp(e, t, n) {
	let { className: r, style: i } = e, { state: a = Nl, ref: o, props: s, stateAttributesMapping: c, enabled: l = !0 } = t, u = l ? fp(r, a) : void 0, d = l ? pp(i, a) : void 0, f = l ? dp(a, c) : Nl, p = l && s ? Ap(s) : void 0, m = l ? up(f, p) ?? {} : Nl;
	return typeof document < "u" && (l ? m.ref = Array.isArray(o) ? Jd([
		m.ref,
		lp(n),
		...o
	]) : qd(m.ref, lp(n), o) : qd(null, null)), l ? (u !== void 0 && (m.className = Ep(m.className, u)), d !== void 0 && (m.style = up(m.style, d)), m) : Nl;
}
function Ap(e) {
	return Array.isArray(e) ? gp(e) : hp(void 0, e);
}
var jp = Symbol.for("react.lazy");
function Mp(e) {
	if (e?.$$typeof !== jp) return e;
	let t = i.Children.toArray(e)[0];
	return /*#__PURE__*/ i.isValidElement(t) ? t : e;
}
function Np(e, t, n, r) {
	if (t) {
		if (typeof t == "function") return t(n, r);
		let e = hp(n, t.props);
		return e.ref = n.ref, /*#__PURE__*/ i.cloneElement(t, e);
	}
	return Pp(e, n);
}
function Pp(e, t) {
	return e === "button" ? /*#__PURE__*/ u("button", {
		type: "button",
		...t,
		key: t.key
	}) : e === "img" ? /*#__PURE__*/ u("img", {
		alt: "",
		...t,
		key: t.key
	}) : /*#__PURE__*/ i.createElement(e, t);
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/internals/constants.mjs
var Fp = { style: { transition: "none" } }, Ip = { fallbackAxisSide: "end" }, Lp = /*#__PURE__*/ i.createContext(null), Rp = () => i.useContext(Lp), zp = $f("portal");
function Bp(e = {}) {
	let { ref: t, container: n, componentProps: r = Nl, elementProps: a } = e, o = op(), s = Rp()?.portalNode, [c, l] = i.useState(null), [u, d] = i.useState(null), f = L((e) => {
		e !== null && d(e);
	}), p = i.useRef(null);
	I(() => {
		if (n === null) {
			p.current && (p.current = null, d(null), l(null));
			return;
		}
		let e = (n && (du(n) ? n : n.current)) ?? s ?? document.body;
		e == null ? p.current && (p.current = null, d(null), l(null)) : p.current !== e && (p.current = e, d(null), l(e));
	}, [n, s]);
	let m = Op("div", r, {
		ref: [t, f],
		props: [{
			id: o,
			[zp]: ""
		}, a]
	}), h = c && m ? /*#__PURE__*/ E.createPortal(m, c) : null;
	return {
		node: u,
		nodeId: /*#__PURE__*/ i.isValidElement(m) ? m.props.id : void 0,
		subtree: h
	};
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/floating-ui-react/utils/createEventEmitter.mjs
function Vp() {
	let e = /* @__PURE__ */ new Map();
	return {
		emit(t, n) {
			e.get(t)?.forEach((e) => e(n));
		},
		on(t, n) {
			e.has(t) || e.set(t, /* @__PURE__ */ new Set()), e.get(t).add(n);
		},
		off(t, n) {
			e.get(t)?.delete(n);
		}
	};
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/floating-ui-react/components/FloatingTree.mjs
var Hp = /*#__PURE__*/ i.createContext(null), Up = /*#__PURE__*/ i.createContext(null), Wp = () => i.useContext(Hp)?.id || null, Gp = (e) => {
	let t = i.useContext(Up);
	return e ?? t;
};
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/utils/resolveRef.mjs
function Kp(e) {
	return e == null ? e : "current" in e ? e.current : e;
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/floating-ui-react/hooks/useClick.mjs
function qp(e, t = {}) {
	let { enabled: n = !0, event: r = "click", toggle: a = !0, ignoreMouse: o = !1, stickIfOpen: s = !0, touchOpenDelay: c = 0, reason: l = wd } = t, u = e.context.dataRef, d = i.useRef(void 0), f = uf(), p = Vl(), m = i.useMemo(() => {
		function t(t, n, r, i) {
			let a = xd(l, n, r);
			t && i === "touch" && c > 0 ? p.start(c, () => {
				e.setOpen(!0, a);
			}) : e.setOpen(t, a);
		}
		function n(t, n, r) {
			let i = u.current.openEvent, o = e.select("domReferenceElement") !== n;
			return t && o || !t || !a ? !0 : i && (typeof s == "function" ? s() : s) ? !r(i.type) : !1;
		}
		return {
			onPointerDown(e) {
				d.current = au(e.pointerType, !0) && iu(e.nativeEvent) ? "virtual" : e.pointerType;
			},
			onMouseDown(i) {
				let a = d.current, s = i.nativeEvent, c = e.select("open");
				if (i.button !== 0 || r === "click" || au(a, !0) && o) return;
				let l = n(c, i.currentTarget, (e) => e === "click" || e === "mousedown"), u = Fu(s), p = dd(u);
				if (p || a === "virtual") {
					t(l, s, p ? u : i.currentTarget, a);
					return;
				}
				let m = i.currentTarget;
				f.request(() => {
					t(l, s, m, a);
				});
			},
			onClick(i) {
				if (r === "mousedown-only") return;
				let a = d.current;
				r === "mousedown" && a ? d.current = void 0 : au(a, !0) && o || t(n(e.select("open"), i.currentTarget, (e) => e === "click" || e === "mousedown" || e === "keydown" || e === "keyup"), i.nativeEvent, i.currentTarget, a);
			},
			onKeyDown() {
				d.current = void 0;
			}
		};
	}, [
		u,
		r,
		o,
		l,
		e,
		s,
		a,
		f,
		p,
		c
	]);
	return i.useMemo(() => n ? { reference: m } : Nl, [n, m]);
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/floating-ui-react/hooks/useClientPoint.mjs
function Jp(e, t) {
	let n = null, r = null, i = !1;
	return {
		contextElement: e || void 0,
		getBoundingClientRect() {
			let a = e?.getBoundingClientRect() || {
				width: 0,
				height: 0,
				x: 0,
				y: 0
			}, o = t.axis === "x" || t.axis === "both", s = t.axis === "y" || t.axis === "both", c = ["mouseenter", "mousemove"].includes(t.dataRef.current.openEvent?.type || "") && t.pointerType !== "touch", l = t.axis === "y" ? a.width : 0, u = t.axis === "x" ? a.height : 0, d = a.x, f = a.y;
			return n == null && t.x && o && (n = a.x - t.x), r == null && t.y && s && (r = a.y - t.y), d -= n || 0, f -= r || 0, (!i || c) && (d = o && t.x != null ? t.x : d, f = s && t.y != null ? t.y : f), i = !0, {
				width: l,
				height: u,
				x: d,
				y: f,
				top: f,
				right: d + l,
				bottom: f + u,
				left: d
			};
		}
	};
}
function Yp(e) {
	return e != null && e.clientX != null;
}
function Xp(e, t = {}) {
	let { enabled: n = !0, axis: r = "both" } = t, a = e.useState("open"), o = e.useState("floatingElement"), s = e.useState("domReferenceElement"), c = e.context.dataRef, l = i.useRef(!1), u = i.useRef(null), [d, f] = i.useState(), [p, m] = i.useState([]), h = L((t) => {
		e.set("positionReference", t);
	}), g = L((t, n, i) => {
		l.current || (!c.current.openEvent || Yp(c.current.openEvent)) && e.set("positionReference", Jp(i ?? s, {
			x: t,
			y: n,
			axis: r,
			dataRef: c,
			pointerType: d
		}));
	}), _ = L((e) => {
		a ? u.current || (g(e.clientX, e.clientY, e.currentTarget), m([])) : g(e.clientX, e.clientY, e.currentTarget);
	}), v = au(d) ? o : a;
	i.useEffect(() => {
		if (!n) {
			h(s);
			return;
		}
		if (!v) return;
		function e() {
			u.current?.(), u.current = null;
		}
		let t = lu(o);
		function r(t) {
			let n = Fu(t);
			Nu(o, n) ? e() : g(t.clientX, t.clientY);
		}
		return !c.current.openEvent || Yp(c.current.openEvent) ? u.current = Gd(t, "mousemove", r) : h(s), e;
	}, [
		v,
		n,
		o,
		c,
		s,
		e,
		g,
		h,
		p
	]), i.useEffect(() => () => {
		e.set("positionReference", null);
	}, [e]), i.useEffect(() => {
		n && !o && (l.current = !1);
	}, [n, o]), i.useEffect(() => {
		!n && a && (l.current = !0);
	}, [n, a]);
	let y = i.useMemo(() => {
		function e(e) {
			f(e.pointerType);
		}
		return {
			onPointerDown: e,
			onPointerEnter: e,
			onMouseMove: _,
			onMouseEnter: _
		};
	}, [_]);
	return i.useMemo(() => n ? {
		reference: y,
		trigger: y
	} : {}, [n, y]);
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/floating-ui-react/hooks/useDismiss.mjs
function Zp() {
	return !1;
}
function Qp(e) {
	return {
		escapeKey: typeof e == "boolean" ? e : e?.escapeKey ?? !1,
		outsidePress: typeof e == "boolean" ? e : e?.outsidePress ?? !0
	};
}
function $p(e, t = {}) {
	let { enabled: n = !0, escapeKey: r = !0, outsidePress: a = !0, outsidePressEvent: o = "sloppy", referencePress: s = Zp, bubbles: c, externalTree: l } = t, u = e.useState("open"), d = e.useState("floatingElement"), { dataRef: f, events: p } = e.context, m = Gp(l), h = L(typeof a == "function" ? a : () => !1), g = typeof a == "function" ? h : a, _ = g !== !1, v = L(() => o), { escapeKey: y, outsidePress: b } = Qp(c), x = i.useRef(!1), S = i.useRef(!1), C = i.useRef(!1), w = i.useRef(!1), T = i.useRef(!1), E = i.useRef(""), D = i.useRef(null), O = Vl(), k = Vl(), ee = Vl(), A = L(() => {
		k.clear(), f.current.insideReactTree = !1;
	}), j = L((e) => {
		let t = f.current.floatingContext?.nodeId;
		return (m ? Qf(m.nodesRef.current, t) : []).some((t) => t.context?.open && !t.context.dataRef.current[e]);
	}), M = L((t) => ld(t, e.select("floatingElement")) || ld(t, e.select("domReferenceElement"))), te = L((t) => {
		s() && e.setOpen(!1, xd(wd, t.nativeEvent));
	}), N = L((t) => {
		if (!u || !n || !r || t.key !== "Escape") return;
		let i = nu(t) ? t.nativeEvent : t;
		if (T.current || i.isComposing || !y && j("__escapeKeyBubbles")) return;
		let a = xd(Fd, i);
		e.setOpen(!1, a), a.isCanceled || t.preventDefault(), !y && !a.isPropagationAllowed && t.stopPropagation();
	}), P = L(() => {
		f.current.insideReactTree = !0, k.start(0, A);
	}), ne = L((t) => {
		if (!u || !n || t.button !== 0) return;
		let r = Fu(t.nativeEvent);
		Nu(e.select("floatingElement"), r) && (x.current || (x.current = !0, S.current = !1));
	}), re = L((e) => {
		u && n && (e.defaultPrevented || e.nativeEvent.defaultPrevented) && x.current && (S.current = !0);
	});
	i.useEffect(() => {
		function e(e) {
			e.open || (w.current = !1);
		}
		return p.on("openchange", e), () => {
			p.off("openchange", e);
		};
	}, [p]), i.useEffect(() => A, [A]), i.useEffect(() => {
		if (!u || !n) return u || (w.current = !1, T.current = !1, E.current = "", D.current = null), A;
		f.current.__escapeKeyBubbles = y, f.current.__outsidePressBubbles = b;
		let t = new Bl(), i = df(d);
		function a() {
			ee.clear(), T.current = !0;
		}
		function o() {
			T.current = !0, ee.start(Ql ? 5 : 0, () => {
				T.current = !1;
			});
		}
		function s() {
			C.current = !0, t.start(0, () => {
				C.current = !1;
			});
		}
		function c() {
			x.current = !1, S.current = !1;
		}
		function l() {
			let e = E.current, t = e === "pen" || !e ? "mouse" : e, n = v(), r = typeof n == "function" ? n() : n;
			return typeof r == "string" ? r : r[t];
		}
		function p(e) {
			let t = l();
			return t === "intentional" && e.type !== "click" || t === "sloppy" && e.type === "click";
		}
		function h(e) {
			let t = f.current.floatingContext?.nodeId, n = m && Qf(m.nodesRef.current, t).some((t) => ld(e, t.context?.elements.floating));
			return M(e) || n;
		}
		function k(n) {
			if (p(n)) {
				n.type !== "click" && !M(n) && (t.clear(), C.current = !1), A();
				return;
			}
			if (f.current.insideReactTree) {
				A();
				return;
			}
			let r = Fu(n), i = `[${$f("inert")}]`, a = fu(r) ? r.getRootNode() : null, o = Array.from((mu(a) ? a : df(e.select("floatingElement"))).querySelectorAll(i)), s = e.context.triggerElements;
			if (r && (s.hasElement(r) || s.hasMatchingElement((e) => Nu(e, r)))) return;
			let c = fu(r) ? r : null;
			for (; c && !Tu(c);) {
				let e = Ou(c);
				if (Tu(e) || !fu(e)) break;
				c = e;
			}
			if (!(o.length && fu(r) && !ud(r) && !Nu(r, e.select("floatingElement")) && o.every((e) => !Nu(c, e)))) {
				if (pu(r) && !("touches" in n)) {
					let e = Tu(r), t = Eu(r), i = /auto|scroll/, a = e || i.test(t.overflowX), o = e || i.test(t.overflowY), s = a && r.clientWidth > 0 && r.scrollWidth > r.clientWidth, c = o && r.clientHeight > 0 && r.scrollHeight > r.clientHeight, l = t.direction === "rtl", u = c && (l ? n.offsetX <= r.offsetWidth - r.clientWidth : n.offsetX > r.clientWidth), d = s && n.offsetY > r.clientHeight;
					if (u || d) return;
				}
				if (!h(n)) {
					if (l() === "intentional") {
						if (n.detail !== 0 && !ru(n) && !w.current) return;
						if (C.current) {
							t.clear(), C.current = !1;
							return;
						}
					}
					typeof g == "function" && !g(n) || j("__outsidePressBubbles") || (e.setOpen(!1, xd(Dd, n)), A());
				}
			}
		}
		function te(t) {
			l() === "sloppy" && t.pointerType !== "touch" && e.select("open") && n && !M(t) && k(t);
		}
		function P(t) {
			if (l() !== "sloppy" || !e.select("open") || !n || M(t)) return;
			let r = t.touches[0];
			r && (D.current = {
				startTime: Date.now(),
				startX: r.clientX,
				startY: r.clientY,
				dismissOnTouchEnd: !1,
				dismissOnMouseDown: !0
			}, O.start(1e3, () => {
				D.current && (D.current.dismissOnTouchEnd = !1, D.current.dismissOnMouseDown = !1);
			}));
		}
		function ne(e, t) {
			let n = Fu(e);
			if (!n) return;
			let r = Gd(n, e.type, () => {
				t(e), r();
			});
		}
		function re(e) {
			E.current = "touch", ne(e, P);
		}
		function ie(e) {
			O.clear(), e.type === "pointerdown" && (e.button === 0 && (w.current = !0), E.current = e.pointerType), (e.type !== "mousedown" || !D.current || D.current.dismissOnMouseDown) && ne(e, (e) => {
				e.type === "pointerdown" ? te(e) : k(e);
			});
		}
		function ae(e) {
			if (e.type === "pointercancel" && (w.current = !1), !x.current) return;
			let n = S.current;
			c(), l() === "intentional" && (e.type === "pointercancel" ? n && s() : h(e) || (n ? s() : (typeof g != "function" || g(e)) && (t.clear(), C.current = !0, A())));
		}
		function oe(e) {
			if (l() !== "sloppy" || !D.current || M(e)) return;
			let t = e.touches[0];
			if (!t) return;
			let n = Math.abs(t.clientX - D.current.startX), r = Math.abs(t.clientY - D.current.startY), i = Math.sqrt(n * n + r * r);
			i > 5 && (D.current.dismissOnTouchEnd = !0), i > 10 && (k(e), O.clear(), D.current = null);
		}
		function F(e) {
			ne(e, oe);
		}
		function se(e) {
			l() === "sloppy" && D.current && !M(e) && (D.current.dismissOnTouchEnd && k(e), O.clear(), D.current = null);
		}
		function ce(e) {
			ne(e, se);
		}
		let le = Kd(r && Kd(Gd(i, "keydown", N), Gd(i, "compositionstart", a), Gd(i, "compositionend", o)), _ && Kd(Gd(i, "click", ie, !0), Gd(i, "pointerdown", ie, !0), Gd(i, "pointerup", ae, !0), Gd(i, "pointercancel", ae, !0), Gd(i, "mousedown", ie, !0), Gd(i, "mouseup", ae, !0), Gd(i, "touchstart", re, {
			capture: !0,
			passive: !0
		}), Gd(i, "touchmove", F, {
			capture: !0,
			passive: !0
		}), Gd(i, "touchend", ce, {
			capture: !0,
			passive: !0
		})));
		return () => {
			le(), t.clear(), c(), C.current = !1;
		};
	}, [
		f,
		d,
		r,
		_,
		g,
		u,
		n,
		y,
		b,
		N,
		A,
		v,
		j,
		M,
		m,
		e,
		O,
		ee
	]);
	let ie = i.useMemo(() => ({
		onKeyDown: N,
		onPointerDown: te,
		onClick: te
	}), [N, te]), ae = i.useMemo(() => ({
		onKeyDown: N,
		onPointerDown: re,
		onMouseDown: re,
		onClickCapture: P,
		onMouseDownCapture(e) {
			P(), ne(e);
		},
		onPointerDownCapture(e) {
			P(), ne(e);
		},
		onMouseUpCapture: P,
		onTouchEndCapture: P,
		onTouchMoveCapture: P
	}), [
		N,
		P,
		ne,
		re
	]);
	return i.useMemo(() => n ? {
		reference: ie,
		floating: ae,
		trigger: ie
	} : {}, [
		n,
		ie,
		ae
	]);
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/floating-ui-react/hooks/useSyncedFloatingRootContext.mjs
function em(e) {
	let { popupStore: t, treatPopupAsFloatingElement: n = !1, floatingRootContext: r, floatingId: i, nested: a, onOpenChange: o } = e, s = t.useState("open"), c = t.useState("activeTriggerElement"), l = t.useState(n ? "popupElement" : "positionerElement"), u = o;
	return t.useSyncedValue("floatingId", i), I(() => {
		let e = {
			open: s,
			floatingId: i,
			referenceElement: c,
			floatingElement: l
		};
		fu(c) && (e.domReferenceElement = c), r.state.positionReference === r.state.referenceElement && (e.positionReference = c), r.update(e);
	}, [
		s,
		i,
		c,
		l,
		r
	]), r.context.onOpenChange = u, r.context.nested = a, r;
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/internals/useTransitionStatus.mjs
function tm(e, t = !1, n = !1, r = !1) {
	let [a, o] = i.useState(e && t ? "idle" : void 0), [s, c] = i.useState(e && !r);
	return e && !s && (c(!0), o("starting")), !e && s && a !== "ending" && !n && o("ending"), !e && !s && a === "ending" && o(void 0), I(() => {
		if (!e && s && a !== "ending" && n) {
			let e = lf.request(() => {
				o("ending");
			});
			return () => {
				lf.cancel(e);
			};
		}
	}, [
		e,
		s,
		a,
		n
	]), I(() => {
		if (!e || t || a === void 0) return;
		let n = lf.request(() => {
			o(void 0);
		});
		return () => {
			lf.cancel(n);
		};
	}, [
		t,
		e,
		a
	]), I(() => {
		if (!e || !t) return;
		e && s && a !== "idle" && o("starting");
		let n = lf.request(() => {
			o("idle");
		});
		return () => {
			lf.cancel(n);
		};
	}, [
		t,
		e,
		s,
		a
	]), {
		mounted: s,
		setMounted: c,
		transitionStatus: a
	};
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/utils/getFiniteAnimations.mjs
function nm(e, t) {
	return e.getAnimations(t).filter((e) => {
		let t = e.effect?.getTiming();
		return t?.duration !== Infinity && t?.iterations !== Infinity;
	});
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/internals/useAnimationsFinished.mjs
var rm = null;
function im(e) {
	if (!rm) {
		let e = [];
		rm = e, queueMicrotask(() => {
			rm = null, E.flushSync(() => {
				for (let t of e) t();
			});
		});
	}
	rm.push(e);
}
function am(e, t = !1, n = !1) {
	let r = uf();
	return L((i, a = null) => {
		r.cancel();
		let o = Kp(e);
		if (o == null) return;
		let s = o, c = () => {
			n ? im(() => {
				a?.aborted || i();
			}) : E.flushSync(i);
		};
		if (typeof s.getAnimations != "function" || globalThis.BASE_UI_ANIMATIONS_DISABLED) {
			i();
			return;
		}
		function l() {
			Promise.all(nm(s).map((e) => e.finished.then(jl))).then(() => {
				a?.aborted || c();
			}, () => {
				a?.aborted || (nm(s).some((e) => e.pending || e.playState !== "finished") ? l() : c());
			});
		}
		if (t) {
			let e = Hu;
			if (!s.hasAttribute(e)) {
				r.request(l);
				return;
			}
			let t = new MutationObserver(() => {
				s.hasAttribute(e) || (t.disconnect(), l());
			});
			t.observe(s, {
				attributes: !0,
				attributeFilter: [e]
			}), a?.addEventListener("abort", () => t.disconnect(), { once: !0 });
		} else r.request(l);
	});
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/internals/useOpenChangeComplete.mjs
function om(e) {
	let { enabled: t = !0, open: n, ref: r, batch: a = !1, onComplete: o } = e, s = L(o), c = am(r, n, a);
	i.useEffect(() => {
		if (!t) return;
		let e = new AbortController();
		return c(s, e.signal), () => {
			e.abort();
		};
	}, [
		t,
		n,
		s,
		c
	]);
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/internals/useUnmountAfterClose.mjs
function sm(e) {
	let { open: t, ref: n, preventUnmountOnClose: r, setPreventUnmountOnClose: a, onUnmount: o, animateInitialOpen: s } = e, c = L(a), { mounted: l, setMounted: u, transitionStatus: d } = tm(t, !1, !1, s), f = !t && r;
	I(() => {
		t && c(!1);
	}, [t, c]);
	let p = i.useRef(l), m = i.useRef(!1), h = np(), g = () => {
		p.current = !1, u(!1), o();
	};
	I(() => {
		p.current = l, m.current && (m.current = !1, !t && l && g());
	});
	let _ = L(() => {
		p.current && (t ? (m.current = !0, h()) : g());
	});
	return om({
		enabled: l && !t && !f,
		open: t,
		ref: n,
		onComplete() {
			t || _();
		}
	}), {
		mounted: l,
		transitionStatus: d,
		preventUnmountingOnClose: f,
		forceUnmount: _
	};
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/utils/popups/popupStoreUtils.mjs
var cm = {
	tabIndex: -1,
	[Iu]: ""
};
function lm(e, t = !1) {
	let n = op(), r = Wp() != null, i = Cl(() => e(n, r)).current;
	return em({
		popupStore: i,
		treatPopupAsFloatingElement: t,
		floatingRootContext: i.state.floatingRootContext,
		floatingId: n,
		nested: r,
		onOpenChange: i.setOpen
	}), i;
}
function um({ handle: e, store: t }) {
	return I(() => e.attachStore(t), [e, t]), null;
}
function dm(e) {
	let t = e.context.triggerElements.size;
	e.select("open") && e.state.triggerCount !== t && e.set("triggerCount", t);
}
function fm(e, t) {
	let n = i.useRef(null);
	return L((r) => {
		let i = n.current;
		if (i !== null) {
			if (i.element === r && i.store === t && i.id === e) return;
			n.current = null;
			let a = i.store;
			a.context.triggerElements.getById(i.id) === i.element && (a.context.triggerElements.delete(i.id), dm(a));
		}
		r !== null && e !== void 0 && (n.current = {
			store: t,
			id: e,
			element: r
		}, t.context.triggerElements.add(e, r), dm(t));
	});
}
function pm(e, t, n, r = !1) {
	let i = e.preventUnmountingOnClose;
	t ? i = !1 : r && (i = !0);
	let a = n?.id ?? null, o = e.activeTriggerId, s = e.activeTriggerElement;
	return (a || t) && (o = a, s = n ?? null), {
		open: t,
		preventUnmountingOnClose: i,
		activeTriggerId: o,
		activeTriggerElement: s,
		openedWithoutTrigger: t ? n == null : e.openedWithoutTrigger
	};
}
function mm(e) {
	let t = !1;
	return e.preventUnmountOnClose = () => {
		t = !0;
	}, () => t;
}
function hm(e, t, n, r = {}) {
	let i = n.reason, a = i === Td, o = t && i === "trigger-focus", s = !t && (i === "trigger-press" || i === "escape-key"), c = mm(n);
	if (e.context.onOpenChange?.(t, n), n.isCanceled) return;
	r.onBeforeDispatch?.(), e.state.floatingRootContext.dispatchOpenChange(t, n);
	let l = () => {
		let i = pm(e.state, t, n.trigger, c()), l = {
			...r.extraState,
			...i
		};
		o ? l.instantType = "focus" : s ? l.instantType = "dismiss" : a && (l.instantType = void 0), e.update(l);
	};
	a ? E.flushSync(l) : l();
}
function gm(e, t, n, r) {
	let i = n.useState("isMountedByTrigger", e), a = fm(e, n), o = L((t) => {
		let i = n.select("open"), a = n.select("activeTriggerId");
		if (a === e) {
			let e = {
				activeTriggerElement: t,
				...i ? r : null
			};
			n.update(e);
		} else if (a == null && i && !n.state.openedWithoutTrigger) {
			let i = {
				activeTriggerId: e ?? null,
				activeTriggerElement: t,
				...r
			};
			n.update(i);
		}
	}), s = L((e) => {
		a(e), e && o(e);
	});
	return I(() => (s(t.current), () => s(null)), [
		s,
		t,
		n,
		e
	]), I(() => {
		if (i) {
			let e = {
				activeTriggerElement: t.current,
				...r
			};
			n.update(e);
		}
	}, [
		i,
		n,
		t,
		...Object.values(r)
	]), {
		registerTrigger: s,
		isMountedByThisTrigger: i
	};
}
function _m(e, t = {}) {
	let { closeOnActiveTriggerUnmount: n = !1 } = t, r = i.useRef(null), a = e.useState("open");
	I(() => {
		if (!a) {
			r.current = null, e.state.triggerCount !== 0 && e.set("triggerCount", 0), e.state.openedWithoutTrigger && e.set("openedWithoutTrigger", !1);
			return;
		}
		let t = e.context.triggerElements.size, i = {};
		e.state.triggerCount !== t && (i.triggerCount = t);
		let o = e.select("activeTriggerId"), s = null;
		if (o) {
			let t = e.context.triggerElements.getById(o);
			if (t) r.current = o, t !== e.state.activeTriggerElement && (i.activeTriggerElement = t);
			else {
				for (let [t, n] of e.context.triggerElements.entries()) if (n === e.state.activeTriggerElement) {
					i.activeTriggerId = t, i.activeTriggerElement = n, r.current = t;
					break;
				}
				i.activeTriggerId === void 0 && (r.current === o ? s = o : r.current = null);
			}
		} else r.current = null;
		if (!s && !o && !e.state.openedWithoutTrigger && t === 1) {
			let t = e.context.triggerElements.entries().next();
			if (!t.done) {
				let [e, n] = t.value;
				i.activeTriggerId = e, i.activeTriggerElement = n, r.current = e;
			}
		}
		(i.triggerCount !== void 0 || i.activeTriggerId !== void 0 || i.activeTriggerElement !== void 0) && e.update(i), s && n && queueMicrotask(() => {
			if (e.select("open") && e.select("activeTriggerId") === s && !e.context.triggerElements.getById(s)) {
				let t = xd(Cd);
				e.setOpen(!1, t), t.isCanceled || e.update({
					activeTriggerId: null,
					activeTriggerElement: null
				});
			}
		});
	}, [
		a,
		e,
		e.useState("triggerCount"),
		e.useState("activeTriggerId"),
		e.useState("activeTriggerElement"),
		n
	]);
}
function vm(e, t, n, r) {
	let { mounted: i, transitionStatus: a, forceUnmount: o } = sm({
		open: e,
		ref: t.context.popupRef,
		preventUnmountOnClose: t.useState("preventUnmountingOnClose"),
		setPreventUnmountOnClose: (e) => t.set("preventUnmountingOnClose", e),
		animateInitialOpen: r,
		onUnmount() {
			t.update({
				activeTriggerId: null,
				activeTriggerElement: null,
				mounted: !1,
				preventUnmountingOnClose: !1
			}), n?.(), t.context.onOpenChangeComplete?.(!1);
		}
	});
	return Cl(() => (t.set("mounted", i), null)), t.useSyncedValues({
		mounted: i,
		transitionStatus: a
	}), {
		forceUnmount: o,
		transitionStatus: a
	};
}
function ym(e, t) {
	e.useSyncedValues(t), I(() => () => {
		e.update({
			activeTriggerProps: Nl,
			inactiveTriggerProps: Nl,
			popupProps: Nl
		});
	}, [e]);
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/utils/popups/popupTriggerMap.mjs
var bm = class {
	idMap = /* @__PURE__ */ new Map();
	add(e, t) {
		this.idMap.set(e, t);
	}
	delete(e) {
		this.idMap.delete(e);
	}
	hasElement(e) {
		for (let t of this.idMap.values()) if (t === e) return !0;
		return !1;
	}
	hasMatchingElement(e) {
		for (let t of this.idMap.values()) if (e(t)) return !0;
		return !1;
	}
	getById(e) {
		return this.idMap.get(e);
	}
	entries() {
		return this.idMap.entries();
	}
	elements() {
		return this.idMap.values();
	}
	get size() {
		return this.idMap.size;
	}
};
// src/shims/use-sync-external-store-with-selector.ts
function xm(e, t, n, r, i) {
	"use no memo";
	let a = S(null), o;
	a.current === null ? (o = {
		hasValue: !1,
		value: null
	}, a.current = o) : o = a.current;
	let [s, c] = x(() => {
		let e = !1, a, s, c = (t) => {
			if (!e) {
				e = !0, a = t;
				let n = r(t);
				if (i !== void 0 && o.hasValue) {
					let e = o.value;
					if (i(e, n)) return s = e, e;
				}
				return s = n, n;
			}
			let n = a, c = s;
			if (Object.is(n, t)) return c;
			let l = r(t);
			return i !== void 0 && i(c, l) ? (a = t, c) : (a = t, s = l, l);
		}, l = n ?? null;
		return [() => c(t()), l === null ? void 0 : () => c(l())];
	}, [
		t,
		n,
		r,
		i
	]), l = w(e, s, c);
	return v(() => {
		o.hasValue = !0, o.value = l;
	}, [l]), _(l), l;
}
// ../../node_modules/.pnpm/@base-ui+utils@0.5.0_@types+react@19.3.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/utils/store/useStore.mjs
var Sm = cp(19) ? Tm : Em;
function Cm(e, t, n, r, i) {
	return Sm(e, t, n, r, i);
}
function wm(e, t, n, r, a) {
	let o = i.useCallback(() => t(e.getSnapshot(), n, r, a), [
		e,
		t,
		n,
		r,
		a
	]);
	return T(e.subscribe, o, o);
}
Dl({
	before(e) {
		e.syncIndex = 0, e.didInitialize || (e.syncTick = 1, e.syncHooks = [], e.didChangeStore = !0, e.getSnapshot = () => {
			let t = !1;
			for (let n = 0; n < e.syncHooks.length; n += 1) {
				let r = e.syncHooks[n], i = r.selector(r.store.state, r.a1, r.a2, r.a3);
				Object.is(r.value, i) || (t = !0, r.value = i);
			}
			return t && (e.syncTick += 1), e.syncTick;
		});
	},
	after(e) {
		e.syncHooks.length > 0 && (e.didChangeStore && (e.didChangeStore = !1, e.subscribe = (t) => {
			let n = /* @__PURE__ */ new Set();
			for (let t of e.syncHooks) n.add(t.store);
			let r = [];
			for (let e of n) r.push(e.subscribe(t));
			return () => {
				for (let e of r) e();
			};
		}), T(e.subscribe, e.getSnapshot, e.getSnapshot));
	}
});
function Tm(e, t, n, r, i) {
	let a = El();
	if (!a) return wm(e, t, n, r, i);
	let o = a.syncIndex;
	a.syncIndex += 1;
	let s;
	return a.didInitialize ? (s = a.syncHooks[o], s.store === e && s.selector === t && Object.is(s.a1, n) && Object.is(s.a2, r) && Object.is(s.a3, i) || (s.store !== e && (a.didChangeStore = !0), s.store = e, s.selector = t, s.a1 = n, s.a2 = r, s.a3 = i, s.value = t(e.getSnapshot(), n, r, i))) : (s = {
		store: e,
		selector: t,
		a1: n,
		a2: r,
		a3: i,
		value: t(e.getSnapshot(), n, r, i)
	}, a.syncHooks.push(s)), s.value;
}
function Em(e, t, n, r, i) {
	return xm(e.subscribe, e.getSnapshot, e.getSnapshot, (e) => t(e, n, r, i));
}
// ../../node_modules/.pnpm/@base-ui+utils@0.5.0_@types+react@19.3.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/utils/store/Store.mjs
var Dm = class {
	static create(e) {
		return new this(e);
	}
	constructor(e) {
		this.state = e, this.listeners = /* @__PURE__ */ new Set(), this.updateTick = 0;
	}
	subscribe = (e) => (this.listeners.add(e), () => {
		this.listeners.delete(e);
	});
	getSnapshot = () => this.state;
	setState(e) {
		if (this.state === e) return;
		this.state = e, this.updateTick += 1;
		let t = this.updateTick;
		for (let n of this.listeners) {
			if (t !== this.updateTick) return;
			n(e);
		}
	}
	update(e) {
		for (let t in e) if (!Object.is(this.state[t], e[t])) {
			this.setState({
				...this.state,
				...e
			});
			return;
		}
	}
	set(e, t) {
		Object.is(this.state[e], t) || this.setState({
			...this.state,
			[e]: t
		});
	}
	notifyAll() {
		let e = { ...this.state };
		this.setState(e);
	}
	use(e, t, n, r) {
		return Cm(this, e, t, n, r);
	}
}, Om = class extends Dm {
	constructor(e, t = {}, n) {
		super(e), this.context = t, this.selectors = n;
	}
	useSyncedValue(e, t) {
		i.useDebugValue(e);
		let n = this;
		I(() => {
			n.state[e] !== t && n.set(e, t);
		}, [
			n,
			e,
			t
		]);
	}
	useSyncedValueWithCleanup(e, t) {
		let n = this;
		I(() => (n.state[e] !== t && n.set(e, t), () => {
			n.set(e, void 0);
		}), [
			n,
			e,
			t
		]);
	}
	useSyncedValues(e) {
		let t = this;
		I(() => {
			t.update(e);
		}, [t, ...Object.values(e)]);
	}
	useControlledProp(e, t) {
		i.useDebugValue(e);
		let n = this, r = t !== void 0;
		I(() => {
			r && !Object.is(n.state[e], t) && n.setState({
				...n.state,
				[e]: t
			});
		}, [
			n,
			e,
			t,
			r
		]);
	}
	select(e, t, n, r) {
		let i = this.selectors[e];
		return i(this.state, t, n, r);
	}
	useState(e, t, n, r) {
		return i.useDebugValue(e), Cm(this, this.selectors[e], t, n, r);
	}
	useContextCallback(e, t) {
		i.useDebugValue(e);
		let n = L(t ?? jl);
		this.context[e] = n;
	}
	useStateSetter(e) {
		let t = i.useRef(void 0);
		return t.current === void 0 && (t.current = (t) => {
			this.set(e, t);
		}), t.current;
	}
	observe(e, t) {
		let n;
		n = typeof e == "function" ? e : this.selectors[e];
		let r = n(this.state);
		return t(r, r, this), this.subscribe((e) => {
			let i = n(e);
			if (!Object.is(r, i)) {
				let e = r;
				r = i, t(i, e, this);
			}
		});
	}
}, km = {
	open: (e) => e.open,
	transitionStatus: (e) => e.transitionStatus,
	domReferenceElement: (e) => e.domReferenceElement,
	referenceElement: (e) => e.positionReference ?? e.referenceElement,
	floatingElement: (e) => e.floatingElement,
	floatingId: (e) => e.floatingId
}, Am = class extends Om {
	constructor(e) {
		let { syncOnly: t, nested: n, onOpenChange: r, triggerElements: i, ...a } = e;
		super({
			...a,
			positionReference: a.referenceElement,
			domReferenceElement: a.referenceElement
		}, {
			onOpenChange: r,
			dataRef: { current: {} },
			events: Vp(),
			nested: n,
			triggerElements: i
		}, km), this.syncOnly = t;
	}
	syncOpenEvent = (e, t) => {
		(!e || !this.state.open || t != null && ou(t)) && (this.context.dataRef.current.openEvent = e ? t : void 0);
	};
	dispatchOpenChange = (e, t) => {
		this.syncOpenEvent(e, t.event);
		let n = {
			open: e,
			reason: t.reason,
			nativeEvent: t.event,
			nested: this.context.nested,
			triggerElement: t.trigger
		};
		this.context.events.emit("openchange", n);
	};
	setOpen = (e, t) => {
		this.syncOnly || this.dispatchOpenChange(e, t), this.context.onOpenChange?.(e, t);
	};
};
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/utils/popups/store.mjs
function jm(e, t, n = !1) {
	return {
		open: !1,
		openProp: void 0,
		mounted: !1,
		transitionStatus: void 0,
		floatingRootContext: new Am({
			open: !1,
			transitionStatus: void 0,
			floatingElement: null,
			referenceElement: null,
			triggerElements: e,
			floatingId: t,
			syncOnly: !0,
			nested: n,
			onOpenChange: void 0
		}),
		floatingId: t,
		triggerCount: 0,
		preventUnmountingOnClose: !1,
		payload: void 0,
		activeTriggerId: null,
		activeTriggerElement: null,
		openedWithoutTrigger: !1,
		triggerIdProp: void 0,
		popupElement: null,
		positionerElement: null,
		activeTriggerProps: Nl,
		inactiveTriggerProps: Nl,
		popupProps: Nl
	};
}
var Mm = (e) => e.triggerIdProp ?? e.activeTriggerId, Nm = (e) => e.openProp ?? e.open, Pm = (e) => (e.popupElement?.id ?? e.floatingId) || void 0;
function Fm(e, t) {
	return t !== void 0 && Nm(e) && Mm(e) === t;
}
function Im(e, t) {
	return Fm(e, t) ? !0 : t !== void 0 && Nm(e) && Mm(e) == null && !e.openedWithoutTrigger && e.triggerCount === 1;
}
var Lm = {
	open: Nm,
	mounted: (e) => e.mounted,
	transitionStatus: (e) => Nm(e) && !e.mounted ? "starting" : e.transitionStatus,
	floatingRootContext: (e) => e.floatingRootContext,
	triggerCount: (e) => e.triggerCount,
	preventUnmountingOnClose: (e) => e.preventUnmountingOnClose,
	payload: (e) => e.payload,
	activeTriggerId: Mm,
	activeTriggerElement: (e) => e.mounted ? e.activeTriggerElement : null,
	popupId: Pm,
	isTriggerActive: (e, t) => t !== void 0 && Mm(e) === t,
	isOpenedByTrigger: (e, t) => Fm(e, t),
	isMountedByTrigger: (e, t) => t !== void 0 && Mm(e) === t && e.mounted,
	triggerProps: (e, t) => t ? e.activeTriggerProps : e.inactiveTriggerProps,
	triggerPopupId: (e, t) => Im(e, t) ? Pm(e) : void 0,
	popupProps: (e) => e.popupProps,
	popupElement: (e) => e.popupElement,
	positionerElement: (e) => e.positionerElement
};
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/utils/popups/usePopupHandleStore.mjs
function Rm(e) {
	let t = i.useCallback((t) => e === void 0 ? jl : e.subscribeStore(t), [e]), n = i.useCallback(() => e === void 0 ? void 0 : e.store, [e]);
	return T(t, n, () => e?.serverStore);
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/floating-ui-react/hooks/useFloatingRootContext.mjs
function zm(e) {
	let { open: t = !1, onOpenChange: n, elements: r = {} } = e, i = op(), a = Wp() != null, o = Cl(() => new Am({
		open: t,
		transitionStatus: void 0,
		onOpenChange: n,
		referenceElement: r.reference ?? null,
		floatingElement: r.floating ?? null,
		triggerElements: new bm(),
		floatingId: i,
		syncOnly: !1,
		nested: a
	})).current;
	return I(() => {
		let e = {
			open: t,
			floatingId: i
		};
		r.reference !== void 0 && (e.referenceElement = r.reference, e.domReferenceElement = fu(r.reference) ? r.reference : null), r.floating !== void 0 && (e.floatingElement = r.floating), o.update(e);
	}, [
		t,
		i,
		r.reference,
		r.floating,
		o
	]), o.context.onOpenChange = n, o.context.nested = a, o;
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/floating-ui-react/hooks/useFocus.mjs
var Bm = Zl && Ql;
function Vm(e, t = {}) {
	let { enabled: n = !0, delay: r } = t, { events: a, dataRef: o } = e.context, s = i.useRef(!1), c = i.useRef(null), l = i.useRef(!0), u = Vl();
	i.useEffect(() => {
		let t = e.select("domReferenceElement");
		if (!n) return;
		let r = lu(t);
		function i() {
			let t = e.select("domReferenceElement");
			!e.select("open") && pu(t) && t === Mu(df(t)) && (s.current = !0, c.current = t);
		}
		function a() {
			l.current = !0;
		}
		function o() {
			l.current = !1;
		}
		return Kd(Gd(r, "blur", i), Bm && Gd(r, "keydown", a, !0), Bm && Gd(r, "pointerdown", o, !0));
	}, [e, n]), i.useEffect(() => {
		if (!n) return;
		function t(t) {
			if (t.reason === "trigger-press" || t.reason === "escape-key") {
				let t = e.select("domReferenceElement");
				fu(t) && (c.current = t, s.current = !0);
			}
		}
		return a.on("openchange", t), () => {
			a.off("openchange", t);
		};
	}, [
		a,
		n,
		e
	]);
	let d = i.useMemo(() => {
		function t() {
			s.current = !1, c.current = null;
		}
		return {
			onMouseLeave() {
				t();
			},
			onFocus(n) {
				let i = n.currentTarget;
				if (s.current) {
					if (c.current === i) return;
					t();
				}
				let a = Fu(n.nativeEvent);
				if (fu(a)) {
					if (Bm && !n.relatedTarget) {
						if (!l.current && !dd(a)) return;
					} else if (!md(a)) return;
				}
				let o = cd(n.relatedTarget, e.context.triggerElements), { nativeEvent: d, currentTarget: f } = n;
				e.select("open") && o || !r ? e.setOpen(!0, xd(Ed, d, f)) : u.start(r, () => {
					s.current || e.setOpen(!0, xd(Ed, d, f));
				});
			},
			onBlur(n) {
				t();
				let r = n.relatedTarget, i = n.nativeEvent, a = fu(r) && r.hasAttribute($f("focus-guard")) && r.getAttribute("data-type") === "outside";
				u.start(0, () => {
					let t = e.select("domReferenceElement"), n = Mu(df(t));
					!r && n === t || Nu(o.current.floatingContext?.refs.floating.current, n) || Nu(t, n) || a || cd(r ?? n, e.context.triggerElements) || e.setOpen(!1, xd(Ed, i));
				});
			}
		};
	}, [
		o,
		r,
		e,
		u
	]);
	return i.useMemo(() => n ? {
		reference: d,
		trigger: d
	} : {}, [n, d]);
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/floating-ui-react/hooks/useHoverInteractionSharedState.mjs
var Hm = class e {
	pointerType = void 0;
	interactedInside = !1;
	handler = void 0;
	blockMouseMove = !0;
	performedPointerEventsMutation = !1;
	pointerEventsScopeElement = null;
	pointerEventsReferenceElement = null;
	pointerEventsFloatingElement = null;
	restTimeoutPending = !1;
	openChangeTimeout = new Bl();
	restTimeout = new Bl();
	handleCloseOptions = void 0;
	static create() {
		return new e();
	}
	dispose = () => {
		this.openChangeTimeout.clear(), this.restTimeout.clear();
	};
	disposeEffect = () => this.dispose;
}, Um = /* @__PURE__ */ new WeakMap();
function Wm(e) {
	if (!e.performedPointerEventsMutation) return;
	let t = e.pointerEventsScopeElement;
	t && Um.get(t) === e && (e.pointerEventsScopeElement?.style.removeProperty("pointer-events"), e.pointerEventsReferenceElement?.style.removeProperty("pointer-events"), e.pointerEventsFloatingElement?.style.removeProperty("pointer-events"), Um.delete(t)), e.performedPointerEventsMutation = !1, e.pointerEventsScopeElement = null, e.pointerEventsReferenceElement = null, e.pointerEventsFloatingElement = null;
}
function Gm(e, t) {
	let { scopeElement: n, referenceElement: r, floatingElement: i } = t, a = Um.get(n);
	a && a !== e && Wm(a), Wm(e), e.performedPointerEventsMutation = !0, e.pointerEventsScopeElement = n, e.pointerEventsReferenceElement = r, e.pointerEventsFloatingElement = i, Um.set(n, e), n.style.pointerEvents = "none", r.style.pointerEvents = "auto", i.style.pointerEvents = "auto";
}
function Km(e) {
	let t = e.context.dataRef.current, n = Cl(() => t.hoverInteractionState ?? Hm.create()).current;
	return t.hoverInteractionState ||= n, Rl(t.hoverInteractionState.disposeEffect), t.hoverInteractionState;
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/floating-ui-react/hooks/useHoverFloatingInteraction.mjs
function qm(e, t = {}) {
	let { enabled: n = !0, closeDelay: r = 0, nodeId: a } = t, o = e.useState("open"), s = e.useState("floatingElement"), c = e.useState("domReferenceElement"), { dataRef: l } = e.context, u = Gp(), d = Wp(), f = Km(e), p = Vl(), m = L(() => yd(l.current.openEvent?.type, f.interactedInside)), h = L(() => bd(l.current.openEvent?.type)), g = L(() => {
		Wm(f);
	});
	I(() => {
		o || (f.pointerType = void 0, f.restTimeoutPending = !1, f.interactedInside = !1, g());
	}, [
		o,
		f,
		g
	]), i.useEffect(() => g, [g]), I(() => {
		if (n && o && f.handleCloseOptions?.blockPointerEvents && h() && fu(c) && s) {
			let e = c, t = s, n = df(s), r = u?.nodesRef.current.find((e) => e.id === d)?.context?.elements.floating;
			r && (r.style.pointerEvents = "");
			let i = f.pointerEventsScopeElement === t ? null : f.pointerEventsScopeElement, a = r === t ? null : r, o = f.handleCloseOptions?.getScope?.() ?? i ?? a ?? Pu(e, "[data-rootownerid]") ?? n.body;
			return Gm(f, {
				scopeElement: o,
				referenceElement: e,
				floatingElement: t
			}), () => {
				g();
			};
		}
	}, [
		n,
		o,
		c,
		s,
		f,
		h,
		u,
		d,
		g
	]), i.useEffect(() => {
		if (!n) return;
		function t() {
			return !!(u && d && Qf(u.nodesRef.current, d).length > 0);
		}
		function i(t) {
			let n = _d(r, "close", f.pointerType), i = () => {
				e.setOpen(!1, xd(Td, t)), u?.events.emit("floating.closed", t);
			};
			n ? f.openChangeTimeout.start(n, i) : (f.openChangeTimeout.clear(), i());
		}
		function o(e) {
			let t = Fu(e);
			fd(t) ? f.interactedInside = Pu(t, "[aria-haspopup]") != null : f.interactedInside = !1;
		}
		function c() {
			f.openChangeTimeout.clear(), p.clear(), u?.events.off("floating.closed", v), g();
		}
		function _(n) {
			if (t() && u) {
				u.events.on("floating.closed", v);
				return;
			}
			if (cd(n.relatedTarget, e.context.triggerElements)) return;
			let r = l.current.floatingContext?.nodeId ?? a, o = n.relatedTarget;
			u && r && fu(o) && Qf(u.nodesRef.current, r, !1).some((e) => Nu(e.context?.elements.floating, o)) || (f.handler ? f.handler(n) : (g(), h() && !m() && i(n)));
		}
		function v(n) {
			u && d && !t() && p.start(0, () => {
				u.events.off("floating.closed", v), e.setOpen(!1, xd(Td, n)), u.events.emit("floating.closed", n);
			});
		}
		let y = s;
		return Kd(y && Gd(y, "mouseenter", c), y && Gd(y, "mouseleave", _), y && Gd(y, "pointerdown", o, !0), () => {
			u?.events.off("floating.closed", v);
		});
	}, [
		n,
		s,
		e,
		l,
		r,
		a,
		h,
		m,
		g,
		f,
		u,
		d,
		p
	]);
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/floating-ui-react/hooks/useHoverReferenceInteraction.mjs
var Jm = { current: null };
function Ym(e, t = {}) {
	let { enabled: n = !0, delay: r = 0, handleClose: a = null, mouseOnly: o = !1, restMs: s = 0, move: c = !0, triggerElementRef: l = Jm, externalTree: u, isActiveTrigger: d = !0, getHandleCloseContext: f, isClosing: p, shouldOpen: m, guardStaleOpen: h = !1 } = t, { dataRef: g, events: _ } = e.context, v = Gp(u), y = Km(e), b = i.useRef(!1), x = $d(a), S = $d(r), C = $d(s), w = $d(n), T = $d(m), D = $d(p), O = L(() => yd(g.current.openEvent?.type, y.interactedInside)), k = L(() => T.current?.() !== !1), ee = L((t, n, r) => {
		let i = e.context.triggerElements;
		if (i.hasElement(n)) return !t || !Nu(t, n);
		if (!fu(r)) return !1;
		let a = r;
		return i.hasMatchingElement((e) => Nu(e, a)) && (!t || !Nu(t, a));
	}), A = L(() => {
		y.handler &&= (df(e.select("domReferenceElement")).removeEventListener("mousemove", y.handler), void 0);
	}), j = L(() => {
		Wm(y);
	});
	return d && (y.handleCloseOptions = a?.__options), i.useEffect(() => A, [A]), i.useEffect(() => {
		if (!n) return;
		function e(e) {
			e.open ? b.current = !1 : (b.current = e.reason === Td, A(), y.openChangeTimeout.clear(), y.restTimeout.clear(), y.blockMouseMove = !0, y.restTimeoutPending = !1);
		}
		return _.on("openchange", e), () => {
			_.off("openchange", e);
		};
	}, [
		n,
		_,
		y,
		A
	]), i.useEffect(() => {
		if (!n) return;
		function t(t, n = !0) {
			let r = _d(S.current, "close", y.pointerType);
			r ? y.openChangeTimeout.start(r, () => {
				e.setOpen(!1, xd(Td, t)), v?.events.emit("floating.closed", t);
			}) : n && (y.openChangeTimeout.clear(), e.setOpen(!1, xd(Td, t)), v?.events.emit("floating.closed", t));
		}
		let r = l.current ?? (d ? e.select("domReferenceElement") : null);
		if (!fu(r)) return;
		function i(t) {
			if (y.openChangeTimeout.clear(), y.blockMouseMove = !1, o && !au(y.pointerType)) return;
			let n = vd(C.current), r = _d(S.current, "open", y.pointerType), i = Fu(t), a = t.currentTarget ?? null, s = e.select("domReferenceElement"), c = a;
			if (fu(i) && !e.context.triggerElements.hasElement(i)) {
				for (let t of e.context.triggerElements.elements()) if (Nu(t, i)) {
					c = t;
					break;
				}
			}
			fu(a) && fu(s) && !e.context.triggerElements.hasElement(a) && Nu(a, s) && (c = s);
			let l = c != null && ee(s, c, i), u = e.select("open"), d = D.current?.() ?? e.select("transitionStatus") === "ending", f = !u && d && b.current, p = !l && fu(c) && fu(s) && Nu(s, c) && f, m = n > 0 && !r, h = l && (u || f) || p, g = !u || l;
			h ? k() && e.setOpen(!0, xd(Td, t, c)) : m || (r ? y.openChangeTimeout.start(r, () => {
				g && k() && e.setOpen(!0, xd(Td, t, c));
			}) : g && k() && e.setOpen(!0, xd(Td, t, c)));
		}
		function a(n) {
			if (O()) {
				j();
				return;
			}
			A();
			let r = df(e.select("domReferenceElement"));
			y.restTimeout.clear(), y.restTimeoutPending = !1;
			let i = g.current.floatingContext ?? f?.();
			if (!cd(n.relatedTarget, e.context.triggerElements)) {
				if (x.current && i) {
					e.select("open") || y.openChangeTimeout.clear();
					let a = l.current;
					y.handler = x.current({
						...i,
						tree: v,
						x: n.clientX,
						y: n.clientY,
						onClose() {
							j(), A(), w.current && !O() && a === e.select("domReferenceElement") && t(n, !0);
						}
					}), r.addEventListener("mousemove", y.handler), y.handler(n);
				} else y.pointerType === "touch" && Nu(e.select("floatingElement"), n.relatedTarget) || t(n);
			}
		}
		function s(e) {
			Nu(r, e.relatedTarget) || (y.openChangeTimeout.clear(), y.restTimeout.clear(), y.restTimeoutPending = !1);
		}
		let u = h ? Gd(r, "mouseout", s) : void 0;
		return c ? Kd(Gd(r, "mousemove", i, { once: !0 }), Gd(r, "mouseenter", i), Gd(r, "mouseleave", a), u) : Kd(Gd(r, "mouseenter", i), Gd(r, "mouseleave", a), u);
	}, [
		A,
		j,
		g,
		S,
		e,
		n,
		x,
		y,
		d,
		ee,
		O,
		o,
		c,
		C,
		l,
		v,
		w,
		f,
		D,
		k,
		h
	]), i.useMemo(() => {
		if (!n) return;
		function t(e) {
			y.pointerType = e.pointerType;
		}
		return {
			onPointerDown: t,
			onPointerEnter: t,
			onMouseMove(t) {
				let { nativeEvent: n } = t, r = t.currentTarget, i = e.select("domReferenceElement"), a = e.select("open"), s = ee(i, r, t.target);
				if (o && !au(y.pointerType)) return;
				if (a && s && y.handleCloseOptions?.blockPointerEvents) {
					let t = e.select("floatingElement");
					if (t) {
						let e = y.handleCloseOptions?.getScope?.() ?? r.ownerDocument.body;
						Gm(y, {
							scopeElement: e,
							referenceElement: r,
							floatingElement: t
						});
					}
				}
				let c = vd(C.current);
				if (a && !s || c === 0 || !s && y.restTimeoutPending && t.movementX ** 2 + t.movementY ** 2 < 2) return;
				y.restTimeout.clear();
				function l() {
					if (y.restTimeoutPending = !1, O()) return;
					let t = e.select("open");
					!y.blockMouseMove && (!t || s) && k() && e.setOpen(!0, xd(Td, n, r));
				}
				y.pointerType === "touch" ? E.flushSync(() => {
					l();
				}) : s && a ? l() : (y.restTimeoutPending = !0, y.restTimeout.start(c, l));
			}
		};
	}, [
		n,
		y,
		O,
		ee,
		o,
		e,
		C,
		k
	]);
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/floating-ui-react/hooks/useListNavigation.mjs
function Xm(e) {
	return Ql && e.movementX === 0 && e.movementY === 0;
}
function Zm(e, t, n) {
	switch (e) {
		case "vertical": return t;
		case "horizontal": return n;
		default: return t || n;
	}
}
function Qm(e, t) {
	return Zm(t, e === "ArrowUp" || e === "ArrowDown", e === "ArrowLeft" || e === "ArrowRight");
}
function $m(e, t, n) {
	return Zm(t, e === "ArrowDown", n ? e === "ArrowLeft" : e === "ArrowRight") || e === "Enter" || e === " " || e === "";
}
function eh(e, t, n) {
	return Zm(t, n ? e === Ru : e === zu, e === Vu);
}
function th(e, t, n, r) {
	return t === "both" || t === "horizontal" && r ? e === "Escape" : Zm(t, n ? e === zu : e === Ru, e === Bu);
}
function nh(e, t) {
	let { listRef: n, activeIndex: r, onNavigate: a = () => {}, enabled: o = !0, selectedIndex: s = null, allowEscape: c = !1, loopFocus: l = !1, nested: u = !1, rtl: d = !1, virtual: f = !1, focusItemOnOpen: p = "auto", focusItemOnHover: m = !0, openOnArrowKeyDown: h = !0, disabledIndices: g = void 0, orientation: _ = "vertical", triggerOrientation: v = _, parentOrientation: y, id: b, resetOnPointerLeave: x = !0, externalTree: S, nestedReturnFocusRef: C, grid: w } = t, T = w != null, E = e.useState("open"), D = e.useState("floatingElement"), O = e.useState("domReferenceElement"), k = e.context.dataRef, ee = hd(D), A = pd(O), j = $d(ee), M = Wp(), te = Gp(S), N = i.useRef(p), P = i.useRef(s ?? -1), ne = i.useRef(null), re = i.useRef(!0), ie = L((e) => {
		a(P.current === -1 ? null : P.current, e);
	}), ae = i.useRef(!!D), oe = i.useRef(E), F = i.useRef(!1), se = i.useRef(!1), ce = i.useRef(null), le = $d(g), ue = $d(E), de = $d(s), fe = $d(x), pe = uf(), me = uf(), he = L(() => {
		pe.cancel();
		function e(e) {
			f || (ce.current = tp(e, {
				sync: F.current,
				preventScroll: !0
			}));
		}
		let t = n.current[P.current], r = se.current;
		t && e(t), (F.current ? (e) => e() : (e) => pe.request(e))(() => {
			let i = n.current[P.current] || t;
			i && (t || e(i), xe && (r || !re.current) && i.scrollIntoView?.({
				block: "nearest",
				inline: "nearest"
			}));
		});
	});
	I(() => {
		k.current.orientation = _;
	}, [k, _]), I(() => {
		E || (ne.current = null), E && p === "auto" || (N.current = p);
	}, [E, p]), I(() => {
		o && (E && D ? (P.current = s ?? -1, N.current && s != null && (se.current = !0, ie())) : ae.current && (P.current = -1, ie()));
	}, [
		o,
		E,
		D,
		s,
		ie
	]), I(() => {
		if (o) {
			if (!E) F.current = !1;
			else if (D) {
				if (r == null) {
					if (F.current = !1, de.current != null) return;
					if (ae.current && (P.current = -1, he()), (!oe.current || !ae.current) && N.current && (ne.current != null || N.current === !0 && ne.current == null)) {
						let e = 0, t = () => {
							n.current[0] == null ? (e < 2 && (e ? (e) => me.request(e) : queueMicrotask)(t), e += 1) : (P.current = ne.current == null || $m(ne.current, v, d) || u ? Wf(n) : Gf(n), ne.current = null, ie());
						};
						t();
					}
				} else Uf(n.current, r) || (P.current = r, he(), se.current = !1);
			}
		}
	}, [
		o,
		E,
		D,
		r,
		de,
		u,
		n,
		v,
		d,
		ie,
		he,
		me
	]), I(() => {
		if (!o || D || !te || f || !ae.current) return;
		let e = te.nodesRef.current, t = e.find((e) => e.id === M)?.context?.elements.floating, n = Mu(df(O ?? t ?? null)), r = e.some((e) => e.context && Nu(e.context.elements.floating, n));
		t && !r && re.current && t.focus({ preventScroll: !0 });
	}, [
		o,
		D,
		O,
		te,
		M,
		f
	]), I(() => {
		oe.current = E, ae.current = !!D;
	});
	let ge = r != null, _e = L((e) => {
		if (!ue.current) return;
		let t = n.current.indexOf(e.currentTarget);
		t !== -1 && (P.current !== t || r !== t) && (P.current = t, ie(e));
	}), ve = L(() => y ?? te?.nodesRef.current.find((e) => e.id === M)?.context?.dataRef?.current.orientation), ye = L(() => Wf(n, le.current)), be = L((t) => {
		if (re.current = !1, F.current = !0, t.which === 229 || !ue.current && t.currentTarget === j.current) return;
		if (u && th(t.key, _, d, T)) {
			Qm(t.key, ve()) || tu(t), e.setOpen(!1, xd(Id, t.nativeEvent));
			let n = C?.current ?? O;
			pu(n) && n.focus();
			return;
		}
		r != null && r !== P.current && !Uf(n.current, r) && (P.current = r);
		let i = P.current, a = Wf(n, g), o = Gf(n, g);
		if (A || (t.key === "Home" && (tu(t), P.current = a, ie(t)), t.key === "End" && (tu(t), P.current = o, ie(t))), w != null) {
			let e = w(t, P.current, n, _, l, d, g, a, o);
			if (e != null && e !== P.current && (P.current = e, ie(t)), _ === "both") return;
		}
		if (Qm(t.key, _)) {
			tu(t);
			let e = Mu(t.currentTarget.ownerDocument);
			if (E && !f && Nu(t.currentTarget, e) && !n.current.some((t) => t != null && Nu(t, e))) {
				P.current = $m(t.key, _, d) ? a : o, ie(t), r === P.current && he();
				return;
			}
			let { index: s, wrapped: u } = Kf(n.current, i, {
				decrement: !$m(t.key, _, d),
				loopFocus: l,
				allowEscape: c,
				disabledIndices: g,
				minIndex: a,
				maxIndex: o
			});
			u && (F.current = !1), P.current = s, ie(t);
		}
	}), xe = i.useMemo(() => ({
		onFocus(e) {
			F.current = !0, _e(e);
		},
		onClick({ currentTarget: e }) {
			f || e.focus({ preventScroll: !0 });
		},
		onMouseMove(e) {
			Xm(e) || (F.current = !0, se.current = !1, m && _e(e));
		},
		onPointerLeave(e) {
			if (!ue.current || !re.current || e.pointerType === "touch") return;
			F.current = !0;
			let t = e.relatedTarget;
			if (m && !n.current.includes(t) && fe.current && (ce.current?.(), ce.current = null, P.current = -1, ie(e), !f)) {
				let e = j.current, t = Mu(df(e));
				e && Nu(e, t) && e.focus({ preventScroll: !0 });
			}
		}
	}), [
		_e,
		ue,
		j,
		m,
		n,
		ie,
		fe,
		f
	]), Se = i.useMemo(() => f && E && ge && { "aria-activedescendant": `${b}-${r}` }, [
		f,
		E,
		ge,
		b,
		r
	]), Ce = i.useMemo(() => ({
		...A ? {} : Se,
		onKeyDown(t) {
			if (t.key === "Tab" && t.shiftKey && E && !f) {
				let n = Fu(t.nativeEvent);
				if (n && !Nu(j.current, n)) return;
				tu(t);
				let r = xd(Pd, t.nativeEvent);
				e.setOpen(!1, r);
				let i = C?.current ?? O;
				!r.isCanceled && pu(i) && i.focus();
			} else be(t);
		},
		onPointerMove(e) {
			Xm(e) || (re.current = !0);
		}
	}), [
		Se,
		be,
		j,
		A,
		e,
		E,
		f,
		O,
		C
	]), we = i.useMemo(() => {
		function t(t) {
			e.setOpen(!0, xd(Id, t.nativeEvent, t.currentTarget));
		}
		function n(e) {
			p === "auto" && ru(e.nativeEvent) && (N.current = !f);
		}
		function r(e) {
			N.current = p, p === "auto" && iu(e.nativeEvent) && (N.current = !0);
		}
		return {
			onKeyDown(n) {
				let r = e.select("open");
				re.current = !1;
				let i = n.key.startsWith("Arrow"), a = eh(n.key, ve(), d), o = Qm(n.key, r ? _ : v), s = (u ? a : o) || n.key === "Enter" || n.key.trim() === "";
				if (f && r && (!u || dd(n.currentTarget))) return be(n);
				if (r || h || !i) {
					if (s) {
						let e = Qm(n.key, ve());
						ne.current = u && e ? null : n.key;
					}
					u ? a && (tu(n), r ? (P.current = ye(), ie(n), f && j.current?.focus()) : t(n)) : o && (de.current != null && (P.current = de.current), tu(n), !r && h ? t(n) : be(n), r && ie(n));
				}
			},
			onFocus(t) {
				t.target === t.currentTarget && e.select("open") && !f && (P.current = -1, ie(t));
			},
			onPointerDown: r,
			onPointerEnter: r,
			onMouseDown: n,
			onClick: n
		};
	}, [
		be,
		p,
		ye,
		u,
		ie,
		e,
		h,
		_,
		v,
		ve,
		d,
		de,
		f,
		j
	]), Te = i.useMemo(() => ({
		...Se,
		...we
	}), [Se, we]);
	return i.useMemo(() => o ? {
		reference: Te,
		floating: Ce,
		item: xe,
		trigger: we
	} : {}, [
		o,
		Te,
		Ce,
		we,
		xe
	]);
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/floating-ui-react/hooks/useTypeahead.mjs
function rh(e, t) {
	let { listRef: n, elementsRef: r, activeIndex: a, onMatch: o, disabledIndices: s, onTyping: c, enabled: l = !0, resetMs: u = 750, selectedIndex: d = null } = t, f = L(c), p = e.useState("open"), m = Vl(), h = i.useRef(""), g = i.useRef(d ?? a ?? -1), _ = i.useRef(null), v = L((e) => {
		function t(e) {
			return r?.current[e];
		}
		function i(e) {
			let n = t(e);
			return n && !Zf(n) || n?.matches(":disabled") ? !1 : s == null || !Yf(Ml, e, s);
		}
		function c(e, t, n = 0) {
			if (e.length === 0) return -1;
			let r = (n % e.length + e.length) % e.length, a = t.toLowerCase();
			for (let t = 0; t < e.length; t += 1) {
				let n = (r + t) % e.length;
				if (e[n]?.toLowerCase().startsWith(a) && i(n)) return n;
			}
			return -1;
		}
		let l = n.current;
		if (h.current.length > 0 && e.key === " " && (tu(e), f?.(!0)), h.current.length > 0 && h.current[0] !== " " && c(l, h.current) === -1 && e.key !== " " && f?.(!1), l == null || e.key.length !== 1 || e.ctrlKey || e.metaKey || e.altKey) return;
		p && e.key !== " " && (tu(e), f?.(!0));
		let v = h.current === "";
		v && (g.current = d ?? a ?? -1), l.every((e, t) => e && i(t) ? e[0]?.toLowerCase() !== e[1]?.toLowerCase() : !0) && h.current === e.key && (h.current = "", g.current = _.current), h.current += e.key, m.start(u, () => {
			h.current = "", g.current = _.current, f?.(!1);
		});
		let y = ((v ? d ?? a ?? -1 : g.current) ?? 0) + 1, b = c(l, h.current, y);
		b === -1 ? e.key !== " " && (h.current = "", f?.(!1)) : (o?.(b, e), _.current = b);
	}), y = L((t) => {
		let n = t.relatedTarget, r = e.select("domReferenceElement"), i = e.select("floatingElement");
		Nu(r, n) || Nu(i, n) || (m.clear(), h.current = "", g.current = _.current, f?.(!1));
	});
	I(() => {
		(p || d === null) && (m.clear(), _.current = null, h.current !== "" && (h.current = "", f?.(!1)));
	}, [
		p,
		d,
		m,
		f
	]);
	let b = i.useMemo(() => ({
		onKeyDown: v,
		onBlur: y
	}), [v, y]);
	return i.useMemo(() => l ? {
		reference: b,
		floating: b
	} : {}, [l, b]);
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/floating-ui-react/safePolygon.mjs
var ih = .1, ah = ih * ih, oh = .5;
function sh(e, t, n, r, i, a) {
	return r >= t != a >= t && e <= (i - n) * (t - r) / (a - r) + n;
}
function ch(e, t, n, r, i, a, o, s, c, l) {
	let u = !1;
	return sh(e, t, n, r, i, a) && (u = !u), sh(e, t, i, a, o, s) && (u = !u), sh(e, t, o, s, c, l) && (u = !u), sh(e, t, c, l, n, r) && (u = !u), u;
}
function lh(e, t, n) {
	return e >= n.x && e <= n.x + n.width && t >= n.y && t <= n.y + n.height;
}
function uh(e, t, n, r, i, a) {
	return e >= Math.min(n, i) && e <= Math.max(n, i) && t >= Math.min(r, a) && t <= Math.max(r, a);
}
function dh(e = {}) {
	let { blockPointerEvents: t = !1 } = e, n = new Bl(), r = ({ x: e, y: t, placement: r, elements: i, onClose: a, nodeId: o, tree: s }) => {
		let c = r?.split("-")[0], l = !1, u = null, d = null, f = typeof performance < "u" ? performance.now() : 0;
		function p(e, t) {
			let n = performance.now(), r = n - f;
			if (u === null || d === null || r === 0) return u = e, d = t, f = n, !1;
			let i = e - u, a = t - d, o = i * i + a * a, s = r * r * ah;
			return u = e, d = t, f = n, o < s;
		}
		function m() {
			n.clear(), a();
		}
		return function(r) {
			n.clear();
			let a = i.domReference, u = i.floating;
			if (!a || !u || c == null || e == null || t == null) return;
			let { clientX: d, clientY: f } = r, h = Fu(r), g = r.type === "mouseleave", _ = Nu(u, h), v = Nu(a, h);
			if (_ && (l = !0, !g)) return;
			if (v && (l = !1, !g)) {
				l = !0;
				return;
			}
			if (g && fu(r.relatedTarget) && Nu(u, r.relatedTarget)) return;
			function y() {
				return !!(s && Qf(s.nodesRef.current, o).length > 0);
			}
			function b() {
				y() || m();
			}
			if (y()) return;
			let x = a.getBoundingClientRect(), S = u.getBoundingClientRect(), C = e > S.right - S.width / 2, w = t > S.bottom - S.height / 2, T = S.width > x.width, E = S.height > x.height, D = (T ? x : S).left, O = (T ? x : S).right, k = (E ? x : S).top, ee = (E ? x : S).bottom;
			if (c === "top" && t >= x.bottom - 1 || c === "bottom" && t <= x.top + 1 || c === "left" && e >= x.right - 1 || c === "right" && e <= x.left + 1) {
				b();
				return;
			}
			let A = !1;
			switch (c) {
				case "top":
					A = uh(d, f, D, x.top + 1, O, S.bottom - 1);
					break;
				case "bottom":
					A = uh(d, f, D, S.top + 1, O, x.bottom - 1);
					break;
				case "left":
					A = uh(d, f, S.right - 1, ee, x.left + 1, k);
					break;
				case "right": A = uh(d, f, x.right - 1, ee, S.left + 1, k);
			}
			if (A) return;
			if (l && !lh(d, f, x) || !g && p(d, f)) {
				b();
				return;
			}
			let j = !1;
			switch (c) {
				case "top": {
					let n = T ? oh / 2 : oh * 4, r = T || C ? e + n : e - n, i = T ? e - n : C ? e + n : e - n, a = t + oh + 1, o = C || T ? S.bottom - oh : S.top, s = C ? T ? S.bottom - oh : S.top : S.bottom - oh;
					j = ch(d, f, r, a, i, a, S.left, o, S.right, s);
					break;
				}
				case "bottom": {
					let n = T ? oh / 2 : oh * 4, r = T || C ? e + n : e - n, i = T ? e - n : C ? e + n : e - n, a = t - oh, o = C || T ? S.top + oh : S.bottom, s = C ? T ? S.top + oh : S.bottom : S.top + oh;
					j = ch(d, f, r, a, i, a, S.left, o, S.right, s);
					break;
				}
				case "left": {
					let n = E ? oh / 2 : oh * 4, r = E || w ? t + n : t - n, i = E ? t - n : w ? t + n : t - n, a = e + oh + 1, o = w || E ? S.right - oh : S.left, s = w ? E ? S.right - oh : S.left : S.right - oh;
					j = ch(d, f, o, S.top, s, S.bottom, a, r, a, i);
					break;
				}
				case "right": {
					let n = E ? oh / 2 : oh * 4, r = E || w ? t + n : t - n, i = E ? t - n : w ? t + n : t - n, a = e - oh, o = w || E ? S.left + oh : S.right, s = w ? E ? S.left + oh : S.right : S.left + oh;
					j = ch(d, f, a, r, a, i, o, S.top, s, S.bottom);
					break;
				}
			}
			j ? l || n.start(40, b) : b();
		};
	};
	return r.__options = {
		...e,
		blockPointerEvents: t
	}, r;
}
// ../../node_modules/.pnpm/@floating-ui+core@1.8.0/node_modules/@floating-ui/core/dist/floating-ui.core.mjs
function fh(e, t, n) {
	let { reference: r, floating: i } = e, a = Df(t), o = Of(t), s = Ef(o), c = Cf(t), l = a === "y", u = r.x + r.width / 2 - i.width / 2, d = r.y + r.height / 2 - i.height / 2, f = r[s] / 2 - i[s] / 2, p;
	switch (c) {
		case "top":
			p = {
				x: u,
				y: r.y - i.height
			};
			break;
		case "bottom":
			p = {
				x: u,
				y: r.y + r.height
			};
			break;
		case "right":
			p = {
				x: r.x + r.width,
				y: d
			};
			break;
		case "left":
			p = {
				x: r.x - i.width,
				y: d
			};
			break;
		default: p = {
			x: r.x,
			y: r.y
		};
	}
	let m = wf(t);
	return m && (p[o] += f * (m === "end" ? 1 : -1) * (n && l ? -1 : 1)), p;
}
async function ph(e, t) {
	t === void 0 && (t = {});
	let { x: n, y: r, platform: i, rects: a, elements: o, strategy: s } = e, { boundary: c = "clippingAncestors", rootBoundary: l = "viewport", elementContext: u = "floating", altBoundary: d = !1, padding: f = 0 } = Sf(t, e), p = Bf(f), m = o[d ? u === "floating" ? "reference" : "floating" : u], h = Vf(await i.getClippingRect({
		element: await (i.isElement == null ? void 0 : i.isElement(m)) ?? !0 ? m : m.contextElement || await (i.getDocumentElement == null ? void 0 : i.getDocumentElement(o.floating)),
		boundary: c,
		rootBoundary: l,
		strategy: s
	})), g = u === "floating" ? {
		x: n,
		y: r,
		width: a.floating.width,
		height: a.floating.height
	} : a.reference, _ = await (i.getOffsetParent == null ? void 0 : i.getOffsetParent(o.floating)), v = await (i.isElement == null ? void 0 : i.isElement(_)) && await (i.getScale == null ? void 0 : i.getScale(_)) || {
		x: 1,
		y: 1
	}, y = Vf(i.convertOffsetParentRelativeRectToViewportRelativeRect ? await i.convertOffsetParentRelativeRectToViewportRelativeRect({
		elements: o,
		rect: g,
		offsetParent: _,
		strategy: s
	}) : g);
	return {
		top: (h.top - y.top + p.top) / v.y,
		bottom: (y.bottom - h.bottom + p.bottom) / v.y,
		left: (h.left - y.left + p.left) / v.x,
		right: (y.right - h.right + p.right) / v.x
	};
}
var mh = 50, hh = async (e, t, n) => {
	let { placement: r = "bottom", strategy: i = "absolute", middleware: a = [], platform: o } = n, s = o.detectOverflow ? o : {
		...o,
		detectOverflow: ph
	}, c = await (o.isRTL == null ? void 0 : o.isRTL(t)), l = await o.getElementRects({
		reference: e,
		floating: t,
		strategy: i
	}), { x: u, y: d } = fh(l, r, c), f = r, p = 0, m = {};
	for (let n = 0; n < a.length; n++) {
		let h = a[n];
		if (!h) continue;
		let { name: g, fn: _ } = h, { x: v, y, data: b, reset: x } = await _({
			x: u,
			y: d,
			initialPlacement: r,
			placement: f,
			strategy: i,
			middlewareData: m,
			rects: l,
			platform: s,
			elements: {
				reference: e,
				floating: t
			}
		});
		u = v ?? u, d = y ?? d, m[g] = {
			...m[g],
			...b
		}, x && p < mh && (p++, typeof x == "object" && (x.placement && (f = x.placement), x.rects && (l = x.rects === !0 ? await o.getElementRects({
			reference: e,
			floating: t,
			strategy: i
		}) : x.rects), {x: u, y: d} = fh(l, f, c)), n = -1);
	}
	return {
		x: u,
		y: d,
		placement: f,
		strategy: i,
		middlewareData: m
	};
}, gh = function(e) {
	return e === void 0 && (e = {}), {
		name: "flip",
		options: e,
		async fn(t) {
			var n;
			let { placement: r, middlewareData: i, rects: a, initialPlacement: o, platform: s, elements: c } = t, { mainAxis: l = !0, crossAxis: u = !0, fallbackPlacements: d, fallbackStrategy: f = "bestFit", fallbackAxisSideDirection: p = "none", flipAlignment: m = !0, ...h } = Sf(e, t);
			if ((n = i.arrow) != null && n.alignmentOffset) return {};
			let g = Cf(r), _ = Df(o), v = Cf(o) === o, y = await (s.isRTL == null ? void 0 : s.isRTL(c.floating)), b = d || (v || !m ? [Rf(o)] : Af(o)), x = p !== "none";
			!d && x && b.push(...Lf(o, m, p, y));
			let S = [o, ...b], C = await s.detectOverflow(t, h), w = [], T = i.flip?.overflows || [];
			if (l && w.push(C[g]), u) {
				let e = kf(r, a, y);
				w.push(C[e[0]], C[e[1]]);
			}
			if (T = [...T, {
				placement: r,
				overflows: w
			}], !w.every((e) => e <= 0)) {
				let e = (i.flip?.index || 0) + 1, t = S[e];
				if (t && (u !== "alignment" || _ === Df(t) || T.every((e) => Df(e.placement) !== _ || e.overflows[0] > 0))) return {
					data: {
						index: e,
						overflows: T
					},
					reset: { placement: t }
				};
				let n = T.filter((e) => e.overflows[0] <= 0).sort((e, t) => e.overflows[1] - t.overflows[1])[0]?.placement;
				if (!n) switch (f) {
					case "bestFit": {
						let e = T.filter((e) => {
							if (x) {
								let t = Df(e.placement);
								return t === _ || t === "y";
							}
							return !0;
						}).map((e) => [e.placement, e.overflows.filter((e) => e > 0).reduce((e, t) => e + t, 0)]).sort((e, t) => e[1] - t[1])[0]?.[0];
						e && (n = e);
						break;
					}
					case "initialPlacement": n = o;
				}
				if (r !== n) return { reset: { placement: n } };
			}
			return {};
		}
	};
}, _h = /*#__PURE__*/ new Set(["left", "top"]);
async function vh(e, t) {
	let { placement: n, platform: r, elements: i } = e, a = await (r.isRTL == null ? void 0 : r.isRTL(i.floating)), o = Cf(n), s = wf(n), c = Df(n) === "y", l = _h.has(o) ? -1 : 1, u = a && c ? -1 : 1, d = Sf(t, e), { mainAxis: f, crossAxis: p, alignmentAxis: m } = typeof d == "number" ? {
		mainAxis: d,
		crossAxis: 0,
		alignmentAxis: null
	} : {
		mainAxis: d.mainAxis || 0,
		crossAxis: d.crossAxis || 0,
		alignmentAxis: d.alignmentAxis
	};
	return s && typeof m == "number" && (p = s === "end" ? m * -1 : m), c ? {
		x: p * u,
		y: f * l
	} : {
		x: f * l,
		y: p * u
	};
}
var yh = function(e) {
	return e === void 0 && (e = 0), {
		name: "offset",
		options: e,
		async fn(t) {
			var n;
			let { x: r, y: i, placement: a, middlewareData: o } = t, s = await vh(t, e);
			return a === o.offset?.placement && (n = o.arrow) != null && n.alignmentOffset ? {} : {
				x: r + s.x,
				y: i + s.y,
				data: {
					...s,
					placement: a
				}
			};
		}
	};
}, bh = function(e) {
	return e === void 0 && (e = {}), {
		name: "shift",
		options: e,
		async fn(t) {
			let { x: n, y: r, placement: i, platform: a } = t, { mainAxis: o = !0, crossAxis: s = !1, limiter: c = { fn: (e) => {
				let { x: t, y: n } = e;
				return {
					x: t,
					y: n
				};
			} }, ...l } = Sf(e, t), u = {
				x: n,
				y: r
			}, d = await a.detectOverflow(t, l), f = Df(i), p = Tf(f), m = u[p], h = u[f], g = (e, t) => xf(t + d[e === "y" ? "top" : "left"], t, t - d[e === "y" ? "bottom" : "right"]);
			o && (m = g(p, m)), s && (h = g(f, h));
			let _ = c.fn({
				...t,
				[p]: m,
				[f]: h
			});
			return {
				..._,
				data: {
					x: _.x - n,
					y: _.y - r,
					enabled: {
						[p]: o,
						[f]: s
					}
				}
			};
		}
	};
}, xh = function(e) {
	return e === void 0 && (e = {}), {
		options: e,
		fn(t) {
			let { x: n, y: r, placement: i, rects: a, middlewareData: o } = t, { offset: s = 0, mainAxis: c = !0, crossAxis: l = !0 } = Sf(e, t), u = {
				x: n,
				y: r
			}, d = Df(i), f = Tf(d), p = u[f], m = u[d], h = Sf(s, t), g = typeof h == "number" ? {
				mainAxis: h,
				crossAxis: 0
			} : {
				mainAxis: h.mainAxis ?? 0,
				crossAxis: h.crossAxis ?? 0
			};
			if (c) {
				let e = f === "y" ? "height" : "width", t = a.reference[f] - a.floating[e] + g.mainAxis, n = a.reference[f] + a.reference[e] - g.mainAxis;
				p < t ? p = t : p > n && (p = n);
			}
			if (l) {
				let e = f === "y" ? "width" : "height", t = _h.has(Cf(i)), n = a.reference[d] - a.floating[e] + (t && o.offset?.[d] || 0) + (t ? 0 : g.crossAxis), r = a.reference[d] + a.reference[e] + (t ? 0 : o.offset?.[d] || 0) - (t ? g.crossAxis : 0);
				m < n ? m = n : m > r && (m = r);
			}
			return {
				[f]: p,
				[d]: m
			};
		}
	};
}, Sh = function(e) {
	return e === void 0 && (e = {}), {
		name: "size",
		options: e,
		async fn(t) {
			let { placement: n, rects: r, platform: i, elements: a } = t, { apply: o = () => {}, ...s } = Sf(e, t), c = await i.detectOverflow(t, s), l = Cf(n), u = wf(n), d = Df(n) === "y", { width: f, height: p } = r.floating, m, h;
			l === "top" || l === "bottom" ? (m = l, h = u === (await (i.isRTL == null ? void 0 : i.isRTL(a.floating)) ? "start" : "end") ? "left" : "right") : (h = l, m = u === "end" ? "top" : "bottom");
			let g = p - c.top - c.bottom, _ = f - c.left - c.right, v = hf(p - c[m], g), y = hf(f - c[h], _), b = t.middlewareData.shift, x = !b, S = v, C = y;
			b != null && b.enabled.x && (C = _), b != null && b.enabled.y && (S = g), x && !u && (d ? C = f - 2 * gf(c.left, c.right) : S = p - 2 * gf(c.top, c.bottom)), await o({
				...t,
				availableWidth: C,
				availableHeight: S
			});
			let w = await i.getDimensions(a.floating);
			return f !== w.width || p !== w.height ? { reset: { rects: !0 } } : {};
		}
	};
};
// ../../node_modules/.pnpm/@floating-ui+dom@1.8.0/node_modules/@floating-ui/dom/dist/floating-ui.dom.mjs
function Ch(e) {
	let t = Eu(e), n = parseFloat(t.width) || 0, r = parseFloat(t.height) || 0, i = pu(e), a = i ? e.offsetWidth : n, o = i ? e.offsetHeight : r, s = _f(n) !== a || _f(r) !== o;
	return s && (n = a, r = o), {
		width: n,
		height: r,
		$: s
	};
}
function wh(e) {
	return fu(e) ? e : e.contextElement;
}
function Th(e) {
	let t = wh(e);
	if (!pu(t)) return yf(1);
	let n = t.getBoundingClientRect(), { width: r, height: i, $: a } = Ch(t), o = (a ? _f(n.width) : n.width) / r, s = (a ? _f(n.height) : n.height) / i;
	return o && Number.isFinite(o) || (o = 1), s && Number.isFinite(s) || (s = 1), {
		x: o,
		y: s
	};
}
var Eh = /*#__PURE__*/ yf(0);
function Dh(e) {
	let t = lu(e);
	return !wu() || !t.visualViewport ? Eh : {
		x: t.visualViewport.offsetLeft,
		y: t.visualViewport.offsetTop
	};
}
function Oh(e, t, n) {
	return t === void 0 && (t = !1), !!n && t && n === lu(e);
}
function kh(e, t, n, r) {
	t === void 0 && (t = !1), n === void 0 && (n = !1);
	let i = e.getBoundingClientRect(), a = wh(e), o = yf(1);
	t && (r ? fu(r) && (o = Th(r)) : o = Th(e));
	let s = Oh(a, n, r) ? Dh(a) : yf(0), c = (i.left + s.x) / o.x, l = (i.top + s.y) / o.y, u = i.width / o.x, d = i.height / o.y;
	if (a && r) {
		let e = lu(a), t = fu(r) ? lu(r) : r, n = e, i = ju(n);
		for (; i && t !== n;) {
			let e = Th(i), t = i.getBoundingClientRect(), r = Eu(i), a = t.left + (i.clientLeft + parseFloat(r.paddingLeft)) * e.x, o = t.top + (i.clientTop + parseFloat(r.paddingTop)) * e.y;
			c *= e.x, l *= e.y, u *= e.x, d *= e.y, c += a, l += o, n = lu(i), i = ju(n);
		}
	}
	return Vf({
		width: u,
		height: d,
		x: c,
		y: l
	});
}
function Ah(e, t) {
	let n = Du(e).scrollLeft;
	return t ? t.left + n : kh(uu(e)).left + n;
}
function jh(e, t) {
	let n = e.getBoundingClientRect();
	return {
		x: n.left + t.scrollLeft - Ah(e, n),
		y: n.top + t.scrollTop
	};
}
function Mh(e) {
	let { elements: t, rect: n, offsetParent: r, strategy: i } = e, a = i === "fixed", o = uu(r), s = t ? _u(t.floating) : !1;
	if (r === o || s && a) return n;
	let c = {
		scrollLeft: 0,
		scrollTop: 0
	}, l = yf(1), u = yf(0), d = pu(r);
	if ((d || !a) && ((cu(r) !== "body" || hu(o)) && (c = Du(r)), d)) {
		let e = kh(r);
		l = Th(r), u.x = e.x + r.clientLeft, u.y = e.y + r.clientTop;
	}
	let f = o && !d && !a ? jh(o, c) : yf(0);
	return {
		width: n.width * l.x,
		height: n.height * l.y,
		x: n.x * l.x - c.scrollLeft * l.x + u.x + f.x,
		y: n.y * l.y - c.scrollTop * l.y + u.y + f.y
	};
}
function Nh(e) {
	return e.getClientRects ? Array.from(e.getClientRects()) : [];
}
function Ph(e) {
	let t = Du(e), n = e.ownerDocument.body, r = gf(e.scrollWidth, e.clientWidth, n.scrollWidth, n.clientWidth), i = gf(e.scrollHeight, e.clientHeight, n.scrollHeight, n.clientHeight), a = -t.scrollLeft + Ah(e), o = -t.scrollTop;
	return Eu(n).direction === "rtl" && (a += gf(e.clientWidth, n.clientWidth) - r), {
		width: r,
		height: i,
		x: a,
		y: o
	};
}
var Fh = 25;
function Ih(e, t, n) {
	n === void 0 && (n = "viewport");
	let r = n === "layoutViewport", i = lu(e), a = uu(e), o = i.visualViewport, s = a.clientWidth, c = a.clientHeight, l = 0, u = 0;
	if (o) {
		let e = !wu() || t === "fixed";
		r ? e || (l = -o.offsetLeft, u = -o.offsetTop) : (s = o.width, c = o.height, e && (l = o.offsetLeft, u = o.offsetTop));
	}
	if (Ah(a) <= 0) {
		let e = a.ownerDocument, t = e.body, n = getComputedStyle(t), r = e.compatMode === "CSS1Compat" && parseFloat(n.marginLeft) + parseFloat(n.marginRight) || 0, i = Math.abs(a.clientWidth - t.clientWidth - r), o = getComputedStyle(a).scrollbarGutter === "stable both-edges" ? i / 2 : i;
		o <= Fh && (s -= o);
	}
	return {
		width: s,
		height: c,
		x: l,
		y: u
	};
}
function Lh(e, t) {
	let n = kh(e, !0, t === "fixed"), r = n.top + e.clientTop, i = n.left + e.clientLeft, a = Th(e);
	return {
		width: e.clientWidth * a.x,
		height: e.clientHeight * a.y,
		x: i * a.x,
		y: r * a.y
	};
}
function Rh(e, t, n) {
	let r;
	if (t === "viewport" || t === "layoutViewport") r = Ih(e, n, t);
	else if (t === "document") r = Ph(uu(e));
	else if (fu(t)) r = Lh(t, n);
	else {
		let n = Dh(e);
		r = {
			x: t.x - n.x,
			y: t.y - n.y,
			width: t.width,
			height: t.height
		};
	}
	return Vf(r);
}
function zh(e, t) {
	let n = t.get(e);
	if (n) return n;
	let r = Au(e, [], !1).filter((e) => fu(e) && cu(e) !== "body"), i = null, a = Eu(e).position === "fixed", o = a ? Ou(e) : e;
	for (; fu(o) && !Tu(o);) {
		let e = Eu(o), t = Su(o), n = i ? i.position : a ? "fixed" : "";
		!t && (n === "fixed" || n === "absolute" && e.position === "static") ? r = r.filter((e) => e !== o) : i = e, o = Ou(o);
	}
	return t.set(e, r), r;
}
function Bh(e) {
	let { element: t, boundary: n, rootBoundary: r, strategy: i } = e, a = [...n === "clippingAncestors" ? _u(t) ? [] : zh(t, this._c) : [].concat(n), r], o = Rh(t, a[0], i), s = o.top, c = o.right, l = o.bottom, u = o.left;
	for (let e = 1; e < a.length; e++) {
		let n = Rh(t, a[e], i);
		s = gf(n.top, s), c = hf(n.right, c), l = hf(n.bottom, l), u = gf(n.left, u);
	}
	return {
		width: c - u,
		height: l - s,
		x: u,
		y: s
	};
}
function Vh(e) {
	let { width: t, height: n } = Ch(e);
	return {
		width: t,
		height: n
	};
}
function Hh(e, t, n) {
	let r = pu(t), i = uu(t), a = n === "fixed", o = kh(e, !0, a, t), s = {
		scrollLeft: 0,
		scrollTop: 0
	}, c = yf(0);
	if ((r || !a) && ((cu(t) !== "body" || hu(i)) && (s = Du(t)), r)) {
		let e = kh(t, !0, a, t);
		c.x = e.x + t.clientLeft, c.y = e.y + t.clientTop;
	}
	!r && i && (c.x = Ah(i));
	let l = i && !r && !a ? jh(i, s) : yf(0);
	return {
		x: o.left + s.scrollLeft - c.x - l.x,
		y: o.top + s.scrollTop - c.y - l.y,
		width: o.width,
		height: o.height
	};
}
function Uh(e) {
	return Eu(e).position === "static";
}
function Wh(e, t) {
	if (!pu(e) || Eu(e).position === "fixed") return null;
	if (t) return t(e);
	let n = e.offsetParent;
	return uu(e) === n && (n = n.ownerDocument.body), n;
}
function Gh(e, t) {
	let n = lu(e);
	if (_u(e)) return n;
	if (!pu(e)) {
		let t = Ou(e);
		for (; t && !Tu(t);) {
			if (fu(t) && !Uh(t)) return t;
			t = Ou(t);
		}
		return n;
	}
	let r = Wh(e, t);
	for (; r && gu(r) && Uh(r);) r = Wh(r, t);
	return r && Tu(r) && Uh(r) && !Su(r) ? n : r || Cu(e) || n;
}
var Kh = async function(e) {
	let t = this.getOffsetParent || Gh, n = this.getDimensions, r = await n(e.floating);
	return {
		reference: Hh(e.reference, await t(e.floating), e.strategy),
		floating: {
			x: 0,
			y: 0,
			width: r.width,
			height: r.height
		}
	};
};
function qh(e) {
	return Eu(e).direction === "rtl";
}
var Jh = {
	convertOffsetParentRelativeRectToViewportRelativeRect: Mh,
	getDocumentElement: uu,
	getClippingRect: Bh,
	getOffsetParent: Gh,
	getElementRects: Kh,
	getClientRects: Nh,
	getDimensions: Vh,
	getScale: Th,
	isElement: fu,
	isRTL: qh
};
function Yh(e, t) {
	return e.x === t.x && e.y === t.y && e.width === t.width && e.height === t.height;
}
function Xh(e, t, n) {
	let r = null, i, a = uu(e);
	function o() {
		var e;
		clearTimeout(i), (e = r) == null || e.disconnect(), r = null;
	}
	function s(n, c) {
		n === void 0 && (n = !1), c === void 0 && (c = 1), o();
		let l = e.getBoundingClientRect(), { left: u, top: d, width: f, height: p } = l;
		if (n || t(), !f || !p) return;
		let m = vf(d), h = vf(a.clientWidth - (u + f)), g = vf(a.clientHeight - (d + p)), _ = vf(u), v = {
			rootMargin: -m + "px " + -h + "px " + -g + "px " + -_ + "px",
			threshold: gf(0, hf(1, c)) || 1
		}, y = !0;
		function b(t) {
			let n = t[0].intersectionRatio;
			if (!Yh(l, e.getBoundingClientRect())) return s();
			if (n !== c) {
				if (!y) return s();
				n ? s(!1, n) : i = setTimeout(() => {
					s(!1, 1e-7);
				}, 1e3);
			}
			y = !1;
		}
		try {
			r = new IntersectionObserver(b, {
				...v,
				root: a.ownerDocument
			});
		} catch {
			r = new IntersectionObserver(b, v);
		}
		r.observe(e);
	}
	let c = lu(e), l = () => s(n);
	return c.addEventListener("resize", l), s(!0), () => {
		c.removeEventListener("resize", l), o();
	};
}
function Zh(e, t, n, r) {
	r === void 0 && (r = {});
	let { ancestorScroll: i = !0, ancestorResize: a = !0, elementResize: o = typeof ResizeObserver == "function", layoutShift: s = typeof IntersectionObserver == "function", animationFrame: c = !1 } = r, l = wh(e), u = i || a ? [...l ? Au(l) : [], ...t ? Au(t) : []] : [];
	u.forEach((e) => {
		i && e.addEventListener("scroll", n), a && e.addEventListener("resize", n);
	});
	let d = l && s ? Xh(l, n, a) : null, f = -1, p = null;
	o && (p = new ResizeObserver((e) => {
		let [r] = e;
		r && r.target === l && p && t && (p.unobserve(t), cancelAnimationFrame(f), f = requestAnimationFrame(() => {
			var e;
			(e = p) == null || e.observe(t);
		})), n();
	}), l && !c && p.observe(l), t && p.observe(t));
	let m, h = c ? kh(e) : null;
	c && g();
	function g() {
		let t = kh(e);
		h && !Yh(h, t) && n(), h = t, m = requestAnimationFrame(g);
	}
	return n(), () => {
		var e;
		u.forEach((e) => {
			i && e.removeEventListener("scroll", n), a && e.removeEventListener("resize", n);
		}), d?.(), (e = p) == null || e.disconnect(), p = null, c && cancelAnimationFrame(m);
	};
}
var Qh = yh, $h = bh, eg = gh, tg = Sh, ng = xh, rg = (e, t, n) => {
	let r = /* @__PURE__ */ new Map(), i = n ?? {}, a = {
		...Jh,
		...i.platform,
		_c: r
	};
	return hh(e, t, {
		...i,
		platform: a
	});
}, ig = typeof document < "u" ? b : function() {};
function ag(e, t) {
	if (e === t) return !0;
	if (typeof e != typeof t) return !1;
	if (typeof e == "function" && e.toString() === t.toString()) return !0;
	let n, r, i;
	if (e && t && typeof e == "object") {
		if (Array.isArray(e)) {
			if (n = e.length, n !== t.length) return !1;
			for (r = n; r-- !== 0;) if (!ag(e[r], t[r])) return !1;
			return !0;
		}
		if (i = Object.keys(e), n = i.length, n !== Object.keys(t).length) return !1;
		for (r = n; r-- !== 0;) if (!{}.hasOwnProperty.call(t, i[r])) return !1;
		for (r = n; r-- !== 0;) {
			let n = i[r];
			if (!(n === "_owner" && e.$$typeof) && !ag(e[n], t[n])) return !1;
		}
		return !0;
	}
	return e !== e && t !== t;
}
function og(e) {
	return typeof window > "u" ? 1 : (e.ownerDocument.defaultView || window).devicePixelRatio || 1;
}
function sg(e, t) {
	let n = og(e);
	return Math.round(t * n) / n;
}
function cg(e) {
	let t = i.useRef(e);
	return ig(() => {
		t.current = e;
	}), t;
}
function lg(e) {
	e === void 0 && (e = {});
	let { placement: t = "bottom", strategy: n = "absolute", middleware: r = [], platform: a, elements: { reference: o, floating: s } = {}, transform: c = !0, whileElementsMounted: l, open: u } = e, [d, f] = i.useState({
		x: 0,
		y: 0,
		strategy: n,
		placement: t,
		middlewareData: {},
		isPositioned: !1
	}), [p, m] = i.useState(r);
	ag(p, r) || m(r);
	let [h, g] = i.useState(null), [_, v] = i.useState(null), y = i.useCallback((e) => {
		e !== C.current && (C.current = e, g(e));
	}, []), b = i.useCallback((e) => {
		e !== w.current && (w.current = e, v(e));
	}, []), x = o || h, S = s || _, C = i.useRef(null), w = i.useRef(null), T = i.useRef(d), D = l != null, O = cg(l), k = cg(a), ee = cg(u), A = i.useCallback(() => {
		if (!C.current || !w.current) return;
		let e = {
			placement: t,
			strategy: n,
			middleware: p
		};
		k.current && (e.platform = k.current), rg(C.current, w.current, e).then((e) => {
			let t = {
				...e,
				isPositioned: ee.current !== !1
			};
			j.current && !ag(T.current, t) && (T.current = t, E.flushSync(() => {
				f(t);
			}));
		});
	}, [
		p,
		t,
		n,
		k,
		ee
	]);
	ig(() => {
		u === !1 && T.current.isPositioned && (T.current.isPositioned = !1, f((e) => ({
			...e,
			isPositioned: !1
		})));
	}, [u]);
	let j = i.useRef(!1);
	ig(() => (j.current = !0, () => {
		j.current = !1;
	}), []), ig(() => {
		if (x && (C.current = x), S && (w.current = S), x && S) {
			if (O.current) return O.current(x, S, A);
			A();
		}
	}, [
		x,
		S,
		A,
		O,
		D
	]);
	let M = i.useMemo(() => ({
		reference: C,
		floating: w,
		setReference: y,
		setFloating: b
	}), [y, b]), te = i.useMemo(() => ({
		reference: x,
		floating: S
	}), [x, S]), N = i.useMemo(() => {
		let e = {
			position: n,
			left: 0,
			top: 0
		};
		if (!te.floating) return e;
		let t = sg(te.floating, d.x), r = sg(te.floating, d.y);
		return c ? {
			...e,
			transform: "translate(" + t + "px, " + r + "px)",
			...og(te.floating) >= 1.5 && { willChange: "transform" }
		} : {
			position: n,
			left: t,
			top: r
		};
	}, [
		n,
		c,
		te.floating,
		d.x,
		d.y
	]);
	return i.useMemo(() => ({
		...d,
		update: A,
		refs: M,
		elements: te,
		floatingStyles: N
	}), [
		d,
		A,
		M,
		te,
		N
	]);
}
var ug = (e, t) => {
	let n = Qh(e);
	return {
		name: n.name,
		fn: n.fn,
		options: [e, t]
	};
}, dg = (e, t) => {
	let n = $h(e);
	return {
		name: n.name,
		fn: n.fn,
		options: [e, t]
	};
}, fg = (e, t) => ({
	fn: ng(e).fn,
	options: [e, t]
}), pg = (e, t) => {
	let n = eg(e);
	return {
		name: n.name,
		fn: n.fn,
		options: [e, t]
	};
}, mg = (e, t) => {
	let n = tg(e);
	return {
		name: n.name,
		fn: n.fn,
		options: [e, t]
	};
}, hg = {
	...Lm,
	disabled: (e) => e.disabled,
	instantType: (e) => e.instantType,
	isInstantPhase: (e) => e.isInstantPhase,
	trackCursorAxis: (e) => e.trackCursorAxis,
	disableHoverablePopup: (e) => e.disableHoverablePopup,
	lastOpenChangeReason: (e) => e.openChangeReason,
	closeOnClick: (e) => e.closeOnClick,
	appliedTriggerProps: (e, t) => t ? e.activeTriggerProps : void 0,
	closeDelay: (e) => e.closeDelay,
	adaptiveOrigin: (e) => e.adaptiveOrigin
}, gg = class extends Om {
	constructor(e, t, n) {
		let r = new bm();
		super(_g(e, r, t, n), vg(r), hg);
	}
	setOpen = (e, t) => {
		hm(this, e, t, { extraState: { openChangeReason: t.reason } });
	};
	cancelPendingOpen(e) {
		this.state.floatingRootContext.dispatchOpenChange(!1, xd(wd, e));
	}
};
function _g(e, t, n, r = !1) {
	return {
		...jm(t, n, r),
		disabled: !1,
		instantType: void 0,
		isInstantPhase: !1,
		trackCursorAxis: "none",
		disableHoverablePopup: !1,
		openChangeReason: null,
		closeOnClick: !0,
		closeDelay: 0,
		adaptiveOrigin: void 0,
		...e
	};
}
function vg(e) {
	return {
		popupRef: /*#__PURE__*/ i.createRef(),
		onOpenChange: void 0,
		onOpenChangeComplete: void 0,
		triggerElements: e
	};
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/tooltip/root/TooltipRoot.mjs
var yg = Ol(function(e) {
	let { disabled: t = !1, defaultOpen: a = !1, open: o, disableHoverablePopup: s = !1, trackCursorAxis: c = "none", actionsRef: l, onOpenChange: u, onOpenChangeComplete: d, handle: f, triggerId: p, defaultTriggerId: m = null, children: h } = e, g = lm((e, t) => new gg({
		open: a,
		openProp: o,
		activeTriggerId: m,
		triggerIdProp: p
	}, e, t));
	g.useControlledProp("openProp", o), g.useControlledProp("triggerIdProp", p), g.useContextCallback("onOpenChange", u), g.useContextCallback("onOpenChangeComplete", d);
	let _ = g.useState("open"), v = !t && _, y = g.useState("activeTriggerId"), b = g.useState("mounted"), x = g.useState("payload");
	g.useSyncedValues({
		trackCursorAxis: c,
		disableHoverablePopup: s,
		disabled: t
	}), _m(g, { closeOnActiveTriggerUnmount: !0 });
	let { forceUnmount: S, transitionStatus: C } = vm(v, g), w = g.useState("isInstantPhase"), T = g.useState("instantType"), E = g.useState("lastOpenChangeReason"), D = i.useRef(null);
	I(() => {
		_ && t && g.setOpen(!1, xd(Bd));
	}, [
		_,
		t,
		g
	]), I(() => {
		C === "ending" && E === "none" || C !== "ending" && w ? (T !== "delay" && (D.current = T), g.set("instantType", "delay")) : D.current !== null && (g.set("instantType", D.current), D.current = null);
	}, [
		C,
		w,
		E,
		T,
		g
	]), I(() => {
		v && (y ?? g.set("payload", void 0));
	}, [
		g,
		y,
		v
	]), i.useImperativeHandle(l, () => ({
		unmount: S,
		close: () => g.setOpen(!1, xd(Vd))
	}), [S, g]);
	let O = v || b || !t && c !== "none";
	return /*#__PURE__*/ r(Il.Provider, {
		value: g,
		children: [
			f && /*#__PURE__*/ n(um, {
				handle: f,
				store: g
			}),
			O && /*#__PURE__*/ n(bg, {
				store: g,
				disabled: t,
				trackCursorAxis: c
			}),
			typeof h == "function" ? h({ payload: x }) : h
		]
	});
});
function bg({ store: e, disabled: t, trackCursorAxis: n }) {
	let r = e.useState("floatingRootContext"), a = $p(r, {
		enabled: !t,
		referencePress: () => e.select("closeOnClick")
	}), o = Xp(r, {
		enabled: !t && n !== "none",
		axis: n === "none" ? void 0 : n
	}), s = i.useMemo(() => hp(o.reference, a.reference), [o.reference, a.reference]);
	return ym(e, {
		activeTriggerProps: s,
		inactiveTriggerProps: s,
		popupProps: a.floating ?? Nl
	}), null;
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/internals/useBaseUiId.mjs
function xg(e) {
	return op(e, "base-ui");
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/tooltip/provider/TooltipProviderContext.mjs
var Sg = /*#__PURE__*/ i.createContext(void 0);
function Cg() {
	return i.useContext(Sg);
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/tooltip/trigger/TooltipTrigger.mjs
var wg = "data-base-ui-tooltip-trigger";
function Tg(e) {
	let t = Fu(e);
	return fu(t) ? t : null;
}
var Eg = kl(function(e, t) {
	let { render: n, className: r, style: a, handle: o, payload: s, disabled: c, delay: l, closeOnClick: u = !0, closeDelay: d, id: f, ...p } = e, m = Ll(!0), h = Rm(o) ?? m;
	if (!h) throw Error(Fl(82));
	let g = xg(f), _ = h.useState("isTriggerActive", g), v = h.useState("isOpenedByTrigger", g), y = h.useState("floatingRootContext"), b = i.useRef(null), x = d ?? 0, { registerTrigger: S, isMountedByThisTrigger: C } = gm(g, b, h, {
		payload: s,
		closeOnClick: u,
		closeDelay: x
	}), w = Cg(), { activeIdRef: T, delayRef: E, isInstantPhase: D, hasProvider: O } = Wd(y, { open: v }), k = Km(y);
	h.useSyncedValue("isInstantPhase", D);
	let ee = h.useState("disabled"), A = c ?? ee, j = $d(A), M = h.useState("trackCursorAxis"), te = h.useState("disableHoverablePopup"), N = i.useRef(!1), P = Vl(), ne = i.useRef(void 0);
	function re() {
		return O && T.current != null ? 0 : l ?? w ?? 600;
	}
	function ie(e) {
		let t = b.current;
		if (!t || !e) return !1;
		let n = Pu(e, `[${wg}]`);
		return n !== null && n !== t && Nu(t, n);
	}
	function ae(e) {
		let t = ie(e);
		return N.current = t, t && (k.openChangeTimeout.clear(), k.restTimeout.clear(), k.restTimeoutPending = !1, P.clear()), t;
	}
	let oe = Ym(y, {
		enabled: !A,
		mouseOnly: !0,
		move: !1,
		handleClose: !te && M !== "both" ? dh() : null,
		restMs: re,
		delay() {
			return d == null && O ? { close: _d(E.current, "close") } : { close: x };
		},
		triggerElementRef: b,
		isActiveTrigger: _,
		isClosing: () => h.select("transitionStatus") === "ending",
		shouldOpen() {
			return !N.current;
		}
	}), F = Vm(y, { enabled: !A }).reference, se = (e) => {
		let t = N.current, n = Tg(e), r = ae(n), i = b.current, a = i && n && Nu(i, n);
		if (r && h.select("open") && h.select("lastOpenChangeReason") === "trigger-hover") h.setOpen(!1, xd(Td, e));
		else if (t && !r && a && !j.current && !h.select("open") && i && au(ne.current)) {
			let t = () => {
				N.current || j.current || h.select("open") || h.setOpen(!0, xd(Td, e, i));
			}, n = re();
			n === 0 ? (P.clear(), t()) : P.start(n, t);
		}
	}, ce = h.useState("appliedTriggerProps", C || M !== "none");
	return Op("button", e, {
		state: { open: v },
		ref: [
			t,
			S,
			b
		],
		props: [
			oe,
			F,
			ce,
			{
				onMouseOver(e) {
					se(e.nativeEvent);
				},
				onFocus(e) {
					ie(Tg(e.nativeEvent)) && e.preventBaseUIHandler();
				},
				onMouseLeave() {
					N.current = !1, P.clear(), ne.current = void 0;
				},
				onPointerEnter(e) {
					ne.current = e.pointerType;
				},
				onPointerDown(e) {
					ne.current = e.pointerType, h.set("closeOnClick", u), u && !h.select("open") && h.cancelPendingOpen(e.nativeEvent);
				},
				onClick(e) {
					u && !h.select("open") && h.cancelPendingOpen(e.nativeEvent);
				},
				id: g,
				[sd]: A ? "" : void 0,
				[wg]: A ? void 0 : ""
			},
			p
		],
		stateAttributesMapping: rd
	});
}), Dg = /*#__PURE__*/ i.createContext(void 0);
function Og() {
	let e = i.useContext(Dg);
	if (e === void 0) throw Error(Fl(70));
	return e;
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/utils/FloatingPortalLite.mjs
var kg = /*#__PURE__*/ i.forwardRef(function(e, t) {
	let { children: n, container: a, className: o, render: s, style: c, ...l } = e, { node: u, subtree: d } = Bp({
		container: a,
		ref: t,
		componentProps: e,
		elementProps: l
	});
	return !d && !u ? null : /*#__PURE__*/ r(i.Fragment, { children: [d, u && /*#__PURE__*/ E.createPortal(n, u)] });
}), Ag = /*#__PURE__*/ i.forwardRef(function(e, t) {
	let { keepMounted: r = !1, ...i } = e;
	return Ll().useState("mounted") || r ? /*#__PURE__*/ n(Dg.Provider, {
		value: r,
		children: /*#__PURE__*/ n(kg, {
			ref: t,
			...i
		})
	}) : null;
}), jg = /*#__PURE__*/ i.createContext(void 0);
function Mg() {
	let e = i.useContext(jg);
	if (e === void 0) throw Error(Fl(71));
	return e;
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/floating-ui-react/hooks/useFloating.mjs
function Ng(e) {
	let { nodeId: t, externalTree: n, rootContext: r } = e, a = r.useState("referenceElement"), o = r.useState("floatingElement"), s = r.useState("domReferenceElement"), c = r.useState("open"), l = r.useState("floatingId"), [u, d] = i.useState(null), f = i.useRef(null), p = Gp(n), m = i.useMemo(() => ({
		reference: a,
		floating: o,
		domReference: s
	}), [
		a,
		o,
		s
	]), h = lg({
		...e,
		elements: {
			...m,
			...u && { reference: u }
		}
	}), g = i.useCallback((e) => {
		let t = fu(e) ? {
			getBoundingClientRect: () => e.getBoundingClientRect(),
			getClientRects: () => e.getClientRects(),
			contextElement: e
		} : e;
		d(t), h.refs.setReference(t);
	}, [h.refs]), _ = i.useMemo(() => ({
		...h.refs,
		setPositionReference: g,
		domReference: f
	}), [h.refs, g]), v = i.useMemo(() => ({
		...h.elements,
		domReference: s
	}), [h.elements, s]), y = i.useMemo(() => ({
		...h,
		dataRef: r.context.dataRef,
		open: c,
		onOpenChange: r.setOpen,
		events: r.context.events,
		floatingId: l,
		refs: _,
		elements: v,
		nodeId: t,
		rootStore: r
	}), [
		h,
		_,
		v,
		t,
		r,
		c,
		l
	]);
	return I(() => {
		s && (f.current = s);
	}, [s]), I(() => {
		r.context.dataRef.current.floatingContext = y;
		let e = p?.nodesRef.current.find((e) => e.id === t);
		e && (e.context = y);
	}), i.useMemo(() => ({
		...h,
		context: y,
		refs: _,
		elements: v,
		rootStore: r
	}), [
		h,
		_,
		v,
		y,
		r
	]);
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/internals/direction-context/DirectionContext.mjs
var Pg = /*#__PURE__*/ i.createContext(void 0);
function Fg() {
	return i.useContext(Pg)?.direction ?? "ltr";
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/floating-ui-react/middleware/arrow.mjs
var Ig = (e) => ({
	name: "arrow",
	options: e,
	async fn(t) {
		let { x: n, y: r, placement: i, rects: a, platform: o, elements: s, middlewareData: c } = t, { element: l, padding: u = 0 } = Sf(e, t) || {};
		if (l == null) return {};
		let d = Bf(u), f = {
			x: n,
			y: r
		}, p = Of(i), m = Ef(p), h = await o.getDimensions(l), g = p === "y", _ = g ? "top" : "left", v = g ? "bottom" : "right", y = g ? "clientHeight" : "clientWidth", b = a.reference[m] + a.reference[p] - f[p] - a.floating[m], x = f[p] - a.reference[p], S = s.floating[y] || a.floating[m], C = b / 2 - x / 2, w = S / 2 - h[m] / 2 - 1, T = Math.min(d[_], w), E = Math.min(d[v], w), D = T, O = S - h[m] - E, k = S / 2 - h[m] / 2 + C, ee = xf(D, k, O), A = !c.arrow && wf(i) != null && k !== ee && a.reference[m] / 2 - (k < D ? T : E) - h[m] / 2 < 0, j = A ? k < D ? k - D : k - O : 0;
		return {
			[p]: f[p] + j,
			data: {
				[p]: ee,
				centerOffset: k - ee - j,
				...A && { alignmentOffset: j }
			},
			reset: A
		};
	}
}), Lg = (e, t) => {
	let { name: n, fn: r } = Ig(e);
	return {
		name: n,
		fn: r,
		options: [e, t]
	};
}, Rg = {
	name: "hide",
	async fn(e) {
		let { width: t, height: n, x: r, y: i } = e.rects.reference, a = t === 0 && n === 0 && r === 0 && i === 0, o = await e.platform.detectOverflow(e, { elementContext: "reference" });
		return { data: { referenceHidden: o.top - n >= 0 || o.right - t >= 0 || o.bottom - n >= 0 || o.left - t >= 0 || a } };
	}
}, zg = {
	sideX: "left",
	sideY: "top"
}, Bg = "--available-width", Vg = "--available-height", Hg = "--anchor-width", Ug = "--anchor-height", Wg = "--transform-origin", Gg = Bg, Kg = Vg;
function qg(e, t, n) {
	let r = e === "inline-start" || e === "inline-end";
	return {
		top: "top",
		right: r ? n ? "inline-start" : "inline-end" : "right",
		bottom: "bottom",
		left: r ? n ? "inline-end" : "inline-start" : "left"
	}[t];
}
function Jg(e, t, n) {
	let { rects: r, placement: i } = e;
	return {
		side: qg(t, Cf(i), n),
		align: wf(i) || "center",
		anchor: {
			width: r.reference.width,
			height: r.reference.height
		},
		positioner: {
			width: r.floating.width,
			height: r.floating.height
		}
	};
}
function Yg(e) {
	return Xg(e, Ng);
}
function Xg(e, t) {
	let { anchor: n, positionMethod: r = "absolute", side: a = "bottom", sideOffset: o = 0, align: s = "center", alignOffset: c = 0, collisionBoundary: l, collisionPadding: u = 5, sticky: d = !1, arrowPadding: f = 5, disableAnchorTracking: p = !1, inline: m, keepMounted: h = !1, floatingRootContext: g, mounted: _, collisionAvoidance: v, shift: y, nodeId: b, adaptiveOrigin: x, lazyFlip: S = !1, externalTree: C } = e, w = v.side || "flip", T = v.align || "flip", E = v.fallbackAxisSide || "end", D = y?.crossAxis ?? !1, O = y?.rootBoundary, k = typeof n == "function" ? n : void 0, ee = L(k), A = k ? ee : n, j = $d(n), M = $d(_), te = Fg() === "rtl", [N, P] = i.useState(null);
	!_ && N !== null && P(null);
	let ne = S === "placement", re = N ? Cf(N) : null, ie = N && ne ? wf(N) || "center" : null, ae = re || {
		top: "top",
		right: "right",
		bottom: "bottom",
		left: "left",
		"inline-end": te ? "left" : "right",
		"inline-start": te ? "right" : "left"
	}[a], oe = ie || s, F = oe === "center" ? ae : `${ae}-${oe}`, se = u;
	typeof se == "number" ? se = {
		top: se,
		right: se,
		bottom: se,
		left: se
	} : se &&= {
		top: se.top || 0,
		right: se.right || 0,
		bottom: se.bottom || 0,
		left: se.left || 0
	};
	let ce = +(a === "bottom"), le = +(a === "top"), ue = +(a === "right"), de = +(a === "left"), fe = {
		boundary: l === "clipping-ancestors" ? "clippingAncestors" : l,
		padding: se
	}, pe = i.useRef(null), me = $d(o), he = $d(c), ge = typeof o == "function" ? 0 : o, _e = typeof c == "function" ? 0 : c, ve = [];
	m && ve.push(m), ve.push(ug((e) => {
		let t = Jg(e, a, te), n = typeof me.current == "function" ? me.current(t) : me.current, r = typeof he.current == "function" ? he.current(t) : he.current;
		return {
			mainAxis: n,
			crossAxis: r,
			alignmentAxis: r
		};
	}, [
		ge,
		_e,
		te,
		a
	]));
	let ye = T === "none" && w !== "shift", be = !ye && (d || D || w === "shift"), xe = w === "none" ? null : pg({
		...fe,
		padding: {
			top: se.top + 1 + ce,
			right: se.right + 1 + de,
			bottom: se.bottom + 1 + le,
			left: se.left + 1 + ue
		},
		mainAxis: !D && w === "flip",
		crossAxis: T === "flip" && "alignment",
		fallbackAxisSideDirection: E
	}), Se = ye ? null : dg({
		...fe,
		rootBoundary: O,
		mainAxis: T !== "none",
		crossAxis: be,
		limiter: d || D ? void 0 : fg((e) => {
			if (!pe.current) return {};
			let { width: t, height: n } = pe.current.getBoundingClientRect(), r = Df(Cf(e.placement)), i = r === "y" ? t : n, a = r === "y" ? se.left + se.right : se.top + se.bottom;
			return { offset: i / 2 + a / 2 };
		})
	}, [
		fe,
		d,
		D,
		O,
		se,
		T
	]);
	w === "shift" || T === "shift" || oe === "center" ? ve.push(Se, xe) : ve.push(xe, Se), ve.push(mg({
		...fe,
		apply({ elements: { floating: e }, availableWidth: t, availableHeight: n, rects: r }) {
			if (!M.current) return;
			let i = e.style;
			i.setProperty(Gg, `${t}px`), i.setProperty(Kg, `${n}px`);
			let a = lu(e).devicePixelRatio || 1, { x: o, y: s, width: c, height: l } = r.reference, u = (Math.round((o + c) * a) - Math.round(o * a)) / a, d = (Math.round((s + l) * a) - Math.round(s * a)) / a;
			i.setProperty(Hg, `${u}px`), i.setProperty(Ug, `${d}px`);
		}
	}), Lg((e) => ({
		element: pe.current || df(e.elements.floating).createElement("div"),
		padding: pe.current ? f : 0
	}), [f]), {
		name: "transformOrigin",
		fn(e) {
			let { elements: { floating: t }, middlewareData: n, placement: r, platform: i, rects: s, y: c } = e, l = Cf(r), u = wf(r), d = Df(l) === "y", f = pe.current, p = typeof o == "function" ? o(Jg(e, a, te)) : o, m;
			m = !f && u && Math.abs(d ? n.shift?.x || 0 : n.shift?.y || 0) <= 1 ? u === "start" === (d && i.isRTL?.(t) === !0) ? "100%" : "0%" : `${(d ? n.arrow?.x || 0 : n.arrow?.y || 0) + (d ? f?.clientWidth || 0 : f?.clientHeight || 0) / 2}px`;
			let h = l === "top" || l === "left" ? `calc(100% + ${p}px)` : `${-p}px`;
			return be && d && Math.abs(n.shift?.y || 0) > p && (h = `${s.reference.y + s.reference.height / 2 - c}px`), t.style.setProperty(Wg, d ? `${m} ${h}` : `${h} ${m}`), {};
		}
	}, Rg, x), I(() => {
		!_ && g && g.update({
			referenceElement: null,
			floatingElement: null,
			domReferenceElement: null,
			positionReference: null
		});
	}, [_, g]);
	let Ce = i.useMemo(() => ({
		ancestorScroll: !p,
		elementResize: !p && typeof ResizeObserver < "u",
		layoutShift: !p && typeof IntersectionObserver < "u"
	}), [p]), { refs: we, elements: Te, x: Ee, y: De, middlewareData: Oe, update: ke, placement: Ae, context: je, isPositioned: Me, floatingStyles: Ne } = t({
		rootContext: g,
		open: h ? _ : void 0,
		placement: F,
		middleware: ve,
		strategy: r,
		whileElementsMounted: h ? void 0 : (...e) => Zh(...e, Ce),
		nodeId: b,
		externalTree: C
	}), { sideX: Pe, sideY: Fe } = Oe.adaptiveOrigin || zg, Ie = Me ? r : "fixed", Le = i.useMemo(() => {
		let e;
		return e = Me ? x ? {
			position: Ie,
			[Pe]: Ee,
			[Fe]: De
		} : {
			...Ne,
			position: Ie
		} : {
			position: Ie,
			top: 0,
			left: 0
		}, e[Gg] = "100vw", e[Kg] = "100vh", Me || (e.opacity = 0), e;
	}, [
		x,
		Ie,
		Pe,
		Ee,
		Fe,
		De,
		Ne,
		Me
	]), Re = i.useRef(null);
	I(() => {
		if (!_) return;
		let e = j.current, t = typeof e == "function" ? e() : e, n = (Zg(t) ? t.current : t) || null;
		n !== Re.current && (we.setPositionReference(n), Re.current = n);
	}, [
		_,
		we,
		A,
		j
	]), i.useEffect(() => {
		if (!_) return;
		let e = j.current;
		typeof e != "function" && Zg(e) && e.current !== Re.current && (we.setPositionReference(e.current), Re.current = e.current);
	}, [
		_,
		we,
		A,
		j
	]), i.useEffect(() => {
		if (h && _ && Te.reference && Te.floating) return Zh(Te.reference, Te.floating, ke, Ce);
	}, [
		h,
		_,
		Te,
		ke,
		Ce
	]);
	let ze = Cf(Ae), Be = qg(a, ze, te), Ve = wf(Ae) || "center", He = !!Oe.hide?.referenceHidden;
	I(() => {
		S && _ && Me && (ze !== ae || ne && Ve !== oe) && P(Ae);
	}, [
		S,
		ne,
		_,
		Me,
		Ae,
		ze,
		Ve,
		ae,
		oe
	]);
	let Ue = i.useMemo(() => ({
		position: "absolute",
		top: Oe.arrow?.y,
		left: Oe.arrow?.x
	}), [Oe.arrow]), We = Oe.arrow?.centerOffset !== 0;
	return i.useMemo(() => ({
		positionerStyles: Le,
		arrowStyles: Ue,
		arrowRef: pe,
		arrowUncentered: We,
		side: Be,
		align: Ve,
		physicalSide: ze,
		anchorHidden: He,
		refs: we,
		context: je,
		isPositioned: Me,
		update: ke
	}), [
		Le,
		Ue,
		pe,
		We,
		Be,
		Ve,
		ze,
		He,
		we,
		je,
		Me,
		ke
	]);
}
function Zg(e) {
	return e != null && "current" in e;
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/internals/getDisabledMountTransitionStyles.mjs
function Qg(e) {
	return e === "starting" ? Fp : Nl;
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/utils/usePositioner.mjs
function $g(e, t, { styles: n, transitionStatus: r, props: i, refs: a, hidden: o, inert: s = !1 }) {
	let c = { ...n };
	return s && (c.pointerEvents = "none"), Op("div", e, {
		state: t,
		ref: a,
		props: [
			{
				role: "presentation",
				hidden: o,
				style: c
			},
			Qg(r),
			i
		],
		stateAttributesMapping: ad
	});
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/tooltip/positioner/TooltipPositioner.mjs
var e_ = /*#__PURE__*/ i.forwardRef(function(e, t) {
	let { render: r, className: a, anchor: o, positionMethod: s = "absolute", side: c = "top", align: l = "center", sideOffset: u = 0, alignOffset: d = 0, collisionBoundary: f = "clipping-ancestors", collisionPadding: p = 5, arrowPadding: m = 5, sticky: h = !1, disableAnchorTracking: g = !1, collisionAvoidance: _ = Ip, style: v, ...y } = e, b = Ll(), x = Og(), S = b.useState("open"), C = b.useState("mounted"), w = b.useState("trackCursorAxis"), T = b.useState("disableHoverablePopup"), E = b.useState("floatingRootContext"), D = b.useState("instantType"), O = b.useState("transitionStatus"), k = Yg({
		anchor: o,
		positionMethod: s,
		floatingRootContext: E,
		mounted: C,
		side: c,
		sideOffset: u,
		align: l,
		alignOffset: d,
		collisionBoundary: f,
		collisionPadding: p,
		sticky: h,
		arrowPadding: m,
		disableAnchorTracking: g,
		keepMounted: x,
		collisionAvoidance: _,
		adaptiveOrigin: b.useState("adaptiveOrigin")
	}), ee = $g(e, i.useMemo(() => ({
		open: S,
		side: k.side,
		align: k.align,
		anchorHidden: k.anchorHidden,
		instant: w === "none" ? D : "tracking-cursor"
	}), [
		S,
		k.side,
		k.align,
		k.anchorHidden,
		w,
		D
	]), {
		styles: k.positionerStyles,
		transitionStatus: O,
		props: y,
		refs: [t, b.useStateSetter("positionerElement")],
		hidden: !C,
		inert: !S || w === "both" || T
	});
	return /*#__PURE__*/ n(jg.Provider, {
		value: k,
		children: ee
	});
}), t_ = /*#__PURE__*/ i.forwardRef(function(e, t) {
	let { render: n, className: r, style: i, ...a } = e, o = Ll(), { side: s, align: c } = Mg(), l = o.useState("open"), u = o.useState("instantType"), d = o.useState("transitionStatus"), f = o.useState("popupProps"), p = o.useState("floatingRootContext"), m = o.useState("disabled"), h = o.useState("closeDelay");
	om({
		open: l,
		ref: o.context.popupRef,
		onComplete() {
			l && o.context.onOpenChangeComplete?.(!0);
		}
	}), qm(p, {
		enabled: !m,
		closeDelay: h
	});
	let g = o.useStateSetter("popupElement");
	return Op("div", e, {
		state: {
			open: l,
			side: s,
			align: c,
			instant: u,
			transitionStatus: d
		},
		ref: [
			t,
			o.context.popupRef,
			g
		],
		props: [
			cm,
			f,
			Qg(d),
			a
		],
		stateAttributesMapping: od
	});
}), n_ = (e, t) => {
	switch (t.length) {
		case 0: return e;
		case 1: return t[0](e);
		case 2: return t[1](t[0](e));
		case 3: return t[2](t[1](t[0](e)));
		case 4: return t[3](t[2](t[1](t[0](e))));
		case 5: return t[4](t[3](t[2](t[1](t[0](e)))));
		case 6: return t[5](t[4](t[3](t[2](t[1](t[0](e))))));
		case 7: return t[6](t[5](t[4](t[3](t[2](t[1](t[0](e)))))));
		case 8: return t[7](t[6](t[5](t[4](t[3](t[2](t[1](t[0](e))))))));
		case 9: return t[8](t[7](t[6](t[5](t[4](t[3](t[2](t[1](t[0](e)))))))));
		default: {
			let n = e;
			for (let e = 0, r = t.length; e < r; e++) n = t[e](n);
			return n;
		}
	}
}, r_ = { pipe() {
	return n_(this, arguments);
} }, i_ = /*#__PURE__*/ function() {
	function e() {}
	return e.prototype = r_, e;
}(), R = function(e, t) {
	if (typeof e == "function") return function() {
		return e(arguments) ? t.apply(this, arguments) : (e) => t(e, ...arguments);
	};
	switch (e) {
		case 0:
		case 1: throw RangeError(`Invalid arity ${e}`);
		case 2: return function(e, n) {
			return arguments.length >= 2 ? t(e, n) : function(n) {
				return t(n, e);
			};
		};
		case 3: return function(e, n, r) {
			return arguments.length >= 3 ? t(e, n, r) : function(r) {
				return t(r, e, n);
			};
		};
		default: return function() {
			if (arguments.length >= e) return t.apply(this, arguments);
			let n = arguments;
			return function(e) {
				return t(e, ...n);
			};
		};
	}
}, a_ = (e) => e, o_ = (e) => () => e, s_ = /*#__PURE__*/ o_(!0), c_ = /*#__PURE__*/ o_(!1), l_ = /*#__PURE__*/ o_(void 0), u_ = l_;
function d_(e, ...t) {
	return n_(e, t);
}
function f_(e, t, n, r, i, a, o, s, c) {
	switch (arguments.length) {
		case 1: return e;
		case 2: return function() {
			return t(e.apply(this, arguments));
		};
		case 3: return function() {
			return n(t(e.apply(this, arguments)));
		};
		case 4: return function() {
			return r(n(t(e.apply(this, arguments))));
		};
		case 5: return function() {
			return i(r(n(t(e.apply(this, arguments)))));
		};
		case 6: return function() {
			return a(i(r(n(t(e.apply(this, arguments))))));
		};
		case 7: return function() {
			return o(a(i(r(n(t(e.apply(this, arguments)))))));
		};
		case 8: return function() {
			return s(o(a(i(r(n(t(e.apply(this, arguments))))))));
		};
		case 9: return function() {
			return c(s(o(a(i(r(n(t(e.apply(this, arguments)))))))));
		};
	}
}
function p_(e) {
	let t = /* @__PURE__ */ new WeakMap();
	return (n) => {
		let r = t.get(n);
		if (r !== void 0) return r;
		let i = e(n);
		return t.set(n, i), i;
	};
}
function m_(e) {
	let t = /* @__PURE__ */ new WeakMap();
	return (n) => {
		let r = t.get(n);
		if (r !== void 0) return r;
		let i = e(n);
		return t.set(n, i), i !== n && t.set(i, i), i;
	};
}
// ../../node_modules/.pnpm/effect@4.1.5_patch_hash=14a7acd734809d8dddbf2c19c4ec01fdd2ffae60a612de42b5ed29860216052a/node_modules/effect/dist/internal/equal.js
var h_ = [
	"line",
	"column",
	"sourceURL",
	"originalLine",
	"originalColumn"
], g_ = (e) => {
	let t = new Set(Reflect.ownKeys(e));
	if (e.constructor === Object) return t;
	if (e instanceof Error) {
		t.delete("stack");
		for (let n of h_) Object.prototype.propertyIsEnumerable.call(e, n) || t.delete(n);
	}
	let n = Object.getPrototypeOf(e), r = n;
	for (; r !== null && r !== Object.prototype;) {
		let e = Reflect.ownKeys(r);
		for (let n = 0; n < e.length; n++) t.add(e[n]);
		r = Object.getPrototypeOf(r);
	}
	return t.has("constructor") && typeof e.constructor == "function" && n === e.constructor.prototype && t.delete("constructor"), t;
}, __ = /*#__PURE__*/ new WeakSet(), v_ = (e) => new Uint8Array(e.buffer, e.byteOffset, e.byteLength), y_ = (e) => e instanceof ArrayBuffer || typeof SharedArrayBuffer < "u" && e instanceof SharedArrayBuffer, b_ = (e) => {
	try {
		return new Uint8Array(e);
	} catch {
		return;
	}
}, x_ = 0, S_ = () => {
	x_++;
};
// ../../node_modules/.pnpm/effect@4.1.5_patch_hash=14a7acd734809d8dddbf2c19c4ec01fdd2ffae60a612de42b5ed29860216052a/node_modules/effect/dist/internal/record.js
function C_(e) {
	let t = Object.keys(e);
	for (let n of Object.getOwnPropertySymbols(e)) Object.prototype.propertyIsEnumerable.call(e, n) && t.push(n);
	return t;
}
function w_(e, t, n) {
	t === "__proto__" ? Object.defineProperty(e, t, {
		value: n,
		writable: !0,
		enumerable: !0,
		configurable: !0
	}) : e[t] = n;
}
function T_(e, t) {
	if (!Object.hasOwn(t, "__proto__")) Object.assign(e, t);
	else for (let n of C_(t)) w_(e, n, t[n]);
}
// ../../node_modules/.pnpm/effect@4.1.5_patch_hash=14a7acd734809d8dddbf2c19c4ec01fdd2ffae60a612de42b5ed29860216052a/node_modules/effect/dist/Predicate.js
function E_(e) {
	return typeof e == "string";
}
function D_(e) {
	return typeof e == "number";
}
function O_(e) {
	return typeof e == "boolean";
}
function k_(e) {
	return typeof e == "bigint";
}
function A_(e) {
	return typeof e == "symbol";
}
function j_(e) {
	return E_(e) || D_(e) || A_(e);
}
function M_(e) {
	return typeof e == "function";
}
function N_(e) {
	return e !== void 0;
}
function P_(e) {
	return e != null;
}
function F_(e) {
	return !0;
}
function I_(e) {
	return typeof e == "object" && !!e && !Array.isArray(e);
}
function L_(e) {
	return typeof e == "object" && !!e || M_(e);
}
var R_ = /*#__PURE__*/ R(2, (e, t) => L_(e) && t in e);
function z_(e) {
	return e instanceof Error;
}
// ../../node_modules/.pnpm/effect@4.1.5_patch_hash=14a7acd734809d8dddbf2c19c4ec01fdd2ffae60a612de42b5ed29860216052a/node_modules/effect/dist/Hash.js
var B_ = "~effect/Hash", V_ = (e) => {
	switch (typeof e) {
		case "number": return J_(e);
		case "bigint": return Y_(e.toString(10));
		case "string": return Y_(e);
		case "function":
		case "object":
			if (e === null) break;
			if (e instanceof Date) return Number.isNaN(e.getTime()) ? Y_("Invalid Date") : Y_(e.toISOString());
			if (e instanceof RegExp) return Y_(e.toString());
			{
				if (__.has(e)) return H_(e);
				let t = iv.get(e);
				if (t !== void 0) return t;
				if (av.has(e)) return S_(), Y_("[Circular]");
				av.add(e);
				let n = x_, r;
				try {
					if (K_(e)) r = e[B_]();
					else if (typeof e == "function") r = H_(e);
					else if (y_(e)) {
						let t = b_(e);
						r = t === void 0 ? H_(e) : $_(t);
					} else r = e instanceof DataView ? $_(v_(e)) : Array.isArray(e) || ArrayBuffer.isView(e) ? $_(e) : e instanceof Map ? ev(e) : e instanceof Set ? nv(e) : Z_(e);
				} finally {
					av.delete(e);
				}
				return n === x_ && iv.set(e, r), r;
			}
	}
	return G_(U_(Y_(String(e))));
}, H_ = (e) => (rv.has(e) || rv.set(e, G_(Math.random() * 4294967296 | 0)), rv.get(e)), U_ = (e) => (e ^= e >>> 16, e = Math.imul(e, 2246822507), e ^= e >>> 13, e = Math.imul(e, 3266489909), e ^ e >>> 16), W_ = /*#__PURE__*/ R(2, (e, t) => U_(Math.imul(e, 2654435761) + Math.imul(t, 2246822507))), G_ = (e) => e & 3221225471 | e >>> 1 & 1073741824, K_ = (e) => R_(e, "~effect/Hash") && typeof e["~effect/Hash"] == "function", q_ = /*#__PURE__*/ new DataView(/*#__PURE__*/ new ArrayBuffer(8)), J_ = (e) => {
	let t = e | 0;
	return t === e ? G_(t) : (q_.setFloat64(0, e === e ? e : NaN), G_(W_(q_.getInt32(0), q_.getInt32(4))));
}, Y_ = (e) => {
	let t = 5381, n = e.length;
	for (; n;) t = t * 33 ^ e.charCodeAt(--n);
	return G_(t);
}, X_ = (e, t) => {
	let n = 12289;
	for (let r of t) n ^= W_(V_(r), V_(e[r]));
	return G_(n);
}, Z_ = (e) => X_(e, g_(e)), Q_ = (e, t) => (n) => {
	let r = e;
	for (let e of n) r ^= t(e);
	return G_(r);
}, $_ = (e) => {
	let t = 6151;
	for (let n of e) t = W_(t, V_(n));
	return G_(t);
}, ev = /*#__PURE__*/ Q_(/*#__PURE__*/ Y_("Map"), ([e, t]) => W_(V_(e), V_(t))), tv = /*#__PURE__*/ Y_("Set"), nv = /*#__PURE__*/ Q_(tv, (e) => W_(tv, V_(e))), rv = /*#__PURE__*/ new WeakMap(), iv = /*#__PURE__*/ new WeakMap(), av = /*#__PURE__*/ new WeakSet(), ov = "~effect/Equal";
function sv() {
	return arguments.length === 1 ? (e) => cv(e, arguments[0]) : cv(arguments[0], arguments[1]);
}
function cv(e, t) {
	if (e === t) return !0;
	if (e == null || t == null) return !1;
	let n = typeof e;
	return n === typeof t ? n === "number" && e !== e && t !== t ? !0 : n !== "object" && n !== "function" || __.has(e) || __.has(t) ? !1 : lv(e, t) : !1;
}
function lv(e, t) {
	let n = dv.length;
	for (let r = n; r-- > 0;) if (dv[r] === e && fv[r] === t) return !0;
	if (n) return uv(e, t);
	let r = pv.get(e);
	r || pv.set(e, r = /* @__PURE__ */ new WeakMap());
	let i = r.get(t);
	return i === void 0 && r.set(t, i = uv(e, t)), i;
}
function uv(e, t) {
	dv.push(e), fv.push(t);
	try {
		return mv(e, t);
	} finally {
		dv.pop(), fv.pop();
	}
}
var dv = [], fv = [], pv = /*#__PURE__*/ new WeakMap();
function mv(e, t) {
	if (V_(e) !== V_(t)) return !1;
	if (e instanceof Date) {
		if (!(t instanceof Date)) return !1;
		let n = e.getTime(), r = t.getTime();
		return n === r || Number.isNaN(n) && Number.isNaN(r);
	}
	if (e instanceof RegExp) return t instanceof RegExp && e.toString() === t.toString();
	let n = xv(e);
	if (n !== xv(t) || typeof e == "function" && !n) return !1;
	if (n) return e[ov](t);
	if (Array.isArray(e)) return !Array.isArray(t) || e.length !== t.length ? !1 : hv(e, t);
	if (y_(e)) {
		if (!y_(t) || e instanceof ArrayBuffer != t instanceof ArrayBuffer) return !1;
		let n = b_(e), r = b_(t);
		return n !== void 0 && r !== void 0 && gv(n, r);
	}
	if (ArrayBuffer.isView(e)) {
		let n = e instanceof DataView;
		return !ArrayBuffer.isView(t) || e.byteLength !== t.byteLength || n !== t instanceof DataView ? !1 : n ? gv(v_(e), v_(t)) : gv(e, t);
	}
	return e instanceof Map ? !(t instanceof Map) || e.size !== t.size ? !1 : vv(e, t, yv, bv) : e instanceof Set ? !(t instanceof Set) || e.size !== t.size ? !1 : vv(e, t, V_, cv) : _v(e, t);
}
function hv(e, t) {
	for (let n = 0; n < e.length; n++) if (!cv(e[n], t[n])) return !1;
	return !0;
}
function gv(e, t) {
	if (e.length !== t.length) return !1;
	for (let n = 0; n < e.length; n++) if (e[n] !== t[n]) return !1;
	return !0;
}
function _v(e, t) {
	let n = g_(e), r = g_(t);
	if (n.size !== r.size) return !1;
	for (let i of n) if (!r.has(i) || !cv(e[i], t[i])) return !1;
	return !0;
}
function vv(e, t, n, r) {
	let i = /* @__PURE__ */ new Map(), a = 0;
	for (let e of t) {
		let t = n(e), r = i.get(t);
		r ? r.push(e) : i.set(t, [e]), a++;
	}
	outer: for (let t of e) {
		let e = i.get(n(t));
		if (e) {
			for (let n = 0; n < e.length; n++) if (r(t, e[n])) {
				e[n] = e[e.length - 1], e.pop(), a--;
				continue outer;
			}
		}
		return !1;
	}
	return a === 0;
}
var yv = (e) => V_(e[0]), bv = (e, t) => cv(e[0], t[0]) && cv(e[1], t[1]), xv = (e) => R_(e, "~effect/Equal") && typeof e["~effect/Equal"] == "function", Sv = /*#__PURE__*/ Symbol.for("~effect/Redactable"), Cv = (e) => R_(e, Sv);
function wv(e) {
	return Cv(e) ? Tv(e) : e;
}
function Tv(e) {
	return e[Sv](globalThis["~effect/Fiber/currentFiber"]?.context ?? Ov);
}
var Ev = "~effect/Fiber/currentFiber", Dv = /*#__PURE__*/ new Map(), Ov = {
	"~effect/Context": {},
	base: Dv,
	depth: 0,
	mapUnsafe: Dv,
	pipe() {
		return n_(this, arguments);
	}
};
// ../../node_modules/.pnpm/effect@4.1.5_patch_hash=14a7acd734809d8dddbf2c19c4ec01fdd2ffae60a612de42b5ed29860216052a/node_modules/effect/dist/Formatter.js
function kv(e, t) {
	let n = t?.space ?? 0, r = /* @__PURE__ */ new WeakSet(), i = n ? typeof n == "number" ? " ".repeat(n) : n : "", a = (e) => i.repeat(e), o = (e, t) => {
		let n = e?.constructor;
		return n && n !== Object.prototype.constructor && n.name ? `${n.name}(${t})` : t;
	}, s = (e) => {
		try {
			return Reflect.ownKeys(e);
		} catch {
			return ["[ownKeys threw]"];
		}
	};
	function c(e, t = 0) {
		try {
			return l(e, t);
		} catch {
			return (typeof e == "object" && e || typeof e == "function") && r.delete(e), "[inspection threw]";
		}
	}
	function l(e, n = 0) {
		if (typeof e == "string") return JSON.stringify(e);
		if (typeof e == "number" || e == null || typeof e == "boolean" || typeof e == "symbol") return String(e);
		if (typeof e == "bigint") return String(e) + "n";
		if (typeof e == "object" || typeof e == "function") {
			if (r.has(e)) return Av;
			r.add(e);
			let l;
			if (Sv in e) l = c(Tv(e), n);
			else if (Array.isArray(e)) l = !i || e.length <= 1 ? `[${e.map((e) => c(e, n)).join(",")}]` : `[\n${a(n + 1)}${e.map((e) => c(e, n + 1)).join(",\n" + a(n + 1))}\n${a(n)}]`;
			else if (e instanceof Date) l = Nv(e);
			else if (!t?.ignoreToString && R_(e, "toString") && typeof e.toString == "function" && e.toString !== Object.prototype.toString && e.toString !== Array.prototype.toString) {
				let t = Pv(e);
				l = e instanceof Error && e.cause !== void 0 ? `${t} (cause: ${c(e.cause, n)})` : t;
			} else if (Symbol.iterator in e) l = `${e.constructor.name}(${c(Array.from(e), n)})`;
			else {
				let t = s(e);
				if (!i || t.length <= 1) {
					let r = `{${t.map((t) => `${jv(t)}:${c(Fv(e, t), n)}`).join(",")}}`;
					l = o(e, r);
				} else {
					let r = `{\n${t.map((t) => `${a(n + 1)}${jv(t)}: ${c(Fv(e, t), n + 1)}`).join(",\n")}\n${a(n)}}`;
					l = o(e, r);
				}
			}
			return r.delete(e), l;
		}
		return String(e);
	}
	return c(e, 0);
}
var Av = "[Circular]";
function jv(e) {
	return typeof e == "string" ? JSON.stringify(e) : String(e);
}
function Mv(e) {
	return e.map((e) => `[${jv(e)}]`).join("");
}
function Nv(e) {
	try {
		return e.toISOString();
	} catch {
		return "Invalid Date";
	}
}
function Pv(e) {
	try {
		let t = e.toString();
		return typeof t == "string" ? t : String(t);
	} catch {
		return "[toString threw]";
	}
}
function Fv(e, t) {
	try {
		return e[t];
	} catch {
		return "[property access threw]";
	}
}
function Iv(e, t) {
	let n = [], r = /* @__PURE__ */ new WeakMap();
	return JSON.stringify(e, function(e, t) {
		let i = Object.getOwnPropertyDescriptor(r.get(this) ?? this, e)?.value, a = R_(i, Sv) ? wv(i) : wv(t);
		if (typeof a == "bigint") return kv(a);
		if (typeof a != "object" || !a) return a;
		let o = a instanceof Error && !R_(a, "toJSON") ? {
			...a,
			name: a.name,
			message: a.message
		} : a;
		for (; n.length > 0 && n[n.length - 1] !== this;) n.pop();
		if (n.includes(a)) return;
		if (n.push(a), o !== a && n.push(o), !Lv(o) || zv(o)) return o;
		let s = Rv(o);
		return r.set(s, o), n.push(s), s;
	}, t?.space) ?? "null";
}
function Lv(e) {
	for (let t of Object.getOwnPropertyNames(e)) if (Object.getOwnPropertyDescriptor(e, t)?.get !== void 0) return !0;
	return !1;
}
function Rv(e) {
	let t = Array.isArray(e) ? [] : {}, n = Array.isArray(e) ? Array.from({ length: e.length }, (e, t) => String(t)) : Object.keys(e);
	for (let r of n) Object.defineProperty(t, r, {
		enumerable: !0,
		get: () => {
			let t = Reflect.get(e, r);
			return Object.getOwnPropertyDescriptor(e, r)?.get === void 0 ? t : wv(t);
		}
	});
	return t;
}
function zv(e) {
	for (let t of [
		Number.prototype.valueOf,
		Boolean.prototype.valueOf,
		String.prototype.valueOf
	]) try {
		return Reflect.apply(t, e, []), !0;
	} catch {}
	return !1;
}
// ../../node_modules/.pnpm/effect@4.1.5_patch_hash=14a7acd734809d8dddbf2c19c4ec01fdd2ffae60a612de42b5ed29860216052a/node_modules/effect/dist/Inspectable.js
var Bv = /*#__PURE__*/ Symbol.for("nodejs.util.inspect.custom"), Vv = (e) => {
	try {
		return e = wv(e), R_(e, "toJSON") && M_(e.toJSON) && e.toJSON.length === 0 ? e.toJSON() : Array.isArray(e) ? e.map(Vv) : e;
	} catch {
		return "[toJSON threw]";
	}
}, Hv = (e, t = 2) => {
	if (typeof e == "string") return e;
	try {
		return typeof e == "object" ? Iv(e, { space: t }) : kv(e, { space: t });
	} catch {
		return String(e);
	}
}, Uv = {
	toJSON() {
		return Vv(this);
	},
	[Bv]() {
		return this.toJSON();
	},
	toString() {
		return kv(this.toJSON());
	}
}, Wv = /*#__PURE__*/ (() => {
	let e = Object.getOwnPropertyDescriptor(Error, "stackTraceLimit");
	return e === void 0 ? Object.isExtensible(Error) : Object.hasOwn(e, "writable") ? e.writable === !0 : e.set !== void 0;
})(), Gv = () => Error.stackTraceLimit, Kv = (e) => {
	Wv && (Error.stackTraceLimit = e);
}, qv = class {
	constructor(e) {
		this.value = e, this.done = !1;
	}
	next(e) {
		return this.done ? (this.value = e, this) : (this.done = !0, {
			value: this.value,
			done: !1
		});
	}
}, Jv = /*#__PURE__*/ (() => {
	let e = "~effect/Utils/internal", t = { [e]: (e) => e() }, n = { [e]: (e) => {
		try {
			return e();
		} finally {}
	} }, r = Gv();
	if (r === 0) return n[e];
	Kv(2);
	let i = t[e](() => /* @__PURE__ */ Error());
	return Kv(r), i.stack?.includes(e) === !0 ? t[e] : n[e];
})(), Yv = "~effect/Effect", Xv = "~effect/Exit", Zv = {
	_A: a_,
	_E: a_,
	_R: a_
}, Qv = `${Yv}/identifier`, $v = `${Yv}/args`, ey = `${Yv}/evaluate`, ty = `${Yv}/successCont`, ny = `${Yv}/failureCont`, ry = `${Yv}/ensureCont`, iy = /*#__PURE__*/ Symbol.for("effect/Effect/Yield"), ay = {
	pipe() {
		return n_(this, arguments);
	},
	toJSON() {
		return { ...this };
	},
	toString() {
		return kv(this.toJSON(), {
			ignoreToString: !0,
			space: 2
		});
	},
	[Bv]() {
		return this.toJSON();
	}
}, oy = {
	[Yv]: Zv,
	...ay,
	[Symbol.iterator]() {
		return new qv(this);
	},
	toJSON() {
		return {
			_id: "Effect",
			op: this[Qv],
			..."~effect/Effect/args" in this ? { args: this[$v] } : void 0
		};
	}
}, sy = (e) => R_(e, Yv), cy = (e) => R_(e, Xv), ly = "~effect/Cause", uy = "~effect/Cause/Reason", dy = (e) => R_(e, ly), fy = class {
	constructor(e) {
		this[ly] = ly, this.reasons = e;
	}
	pipe() {
		return n_(this, arguments);
	}
	toJSON() {
		return {
			_id: "Cause",
			reasons: this.reasons.map((e) => e.toJSON())
		};
	}
	toString() {
		return `Cause(${kv(this.reasons)})`;
	}
	[Bv]() {
		return this.toJSON();
	}
	[ov](e) {
		return dy(e) && this.reasons.length === e.reasons.length && this.reasons.every((t, n) => sv(t, e.reasons[n]));
	}
	[B_]() {
		return $_(this.reasons);
	}
}, py = /*#__PURE__*/ new WeakMap(), my = class {
	[uy];
	annotations;
	_tag;
	constructor(e, t, n) {
		if (this[uy] = uy, this._tag = e, t !== hy && typeof n == "object" && n && t.size > 0) {
			let e = py.get(n);
			e && (t = new Map([...e, ...t])), py.set(n, t);
		}
		this.annotations = t;
	}
	annotate(e, t) {
		if (e.mapUnsafe.size === 0) return this;
		let n = new Map(this.annotations);
		if (e.mapUnsafe.forEach((e, r) => {
			t?.overwrite !== !0 && n.has(r) || n.set(r, e);
		}), t?.overwrite !== !0 && n.size === this.annotations.size) return this;
		let r = Object.assign(Object.create(Object.getPrototypeOf(this)), this);
		return r.annotations = n, r;
	}
	pipe() {
		return n_(this, arguments);
	}
	toString() {
		return kv(this);
	}
	[Bv]() {
		return this.toString();
	}
}, hy = /*#__PURE__*/ new Map(), gy = class extends my {
	constructor(e, t = hy) {
		super("Fail", t, e), this.error = e;
	}
	toString() {
		return `Fail(${kv(this.error)})`;
	}
	toJSON() {
		return {
			_tag: "Fail",
			error: this.error
		};
	}
	[ov](e) {
		return Ey(e) && sv(this.error, e.error) && sv(this.annotations, e.annotations);
	}
	[B_]() {
		return W_(Y_(this._tag))(W_(V_(this.error))(V_(this.annotations)));
	}
}, _y = (e) => new fy(e), vy = (e, t) => {
	let n = /* @__PURE__ */ new Map(), r = [];
	for (let i of e.concat(t)) {
		let e = V_(i), t = n.get(e);
		if (t === void 0) n.set(e, [i]);
		else if (t.some((e) => sv(e, i))) continue;
		else t.push(i);
		r.push(i);
	}
	return r;
}, yy = /*#__PURE__*/ R(2, (e, t) => {
	if (e.reasons.length === 0) return t;
	if (t.reasons.length === 0) return e;
	let n = new fy(vy(e.reasons, t.reasons));
	return sv(e, n) ? e : n;
}), by = (e, t) => {
	let n = e.reasons.slice();
	for (let e of t.reasons) Oy(e) && !n.some((t) => Oy(t) && t.fiberId === e.fiberId && t.annotations === e.annotations) && n.push(e);
	return n.length === e.reasons.length ? e : new fy(n);
}, xy = /*#__PURE__*/ new fy([]), Sy = (e) => new fy([new gy(e)]), Cy = class extends my {
	constructor(e, t = hy) {
		super("Die", t, e), this.defect = e;
	}
	toString() {
		return `Die(${kv(this.defect)})`;
	}
	toJSON() {
		return {
			_tag: "Die",
			defect: this.defect
		};
	}
	[ov](e) {
		return Dy(e) && sv(this.defect, e.defect) && sv(this.annotations, e.annotations);
	}
	[B_]() {
		return W_(Y_(this._tag))(W_(V_(this.defect))(V_(this.annotations)));
	}
}, wy = (e) => new fy([new Cy(e)]), Ty = /*#__PURE__*/ R((e) => dy(e[0]), (e, t, n) => t.mapUnsafe.size === 0 ? e : new fy(e.reasons.map((e) => e.annotate(t, n)))), Ey = (e) => e._tag === "Fail", Dy = (e) => e._tag === "Die", Oy = (e) => e._tag === "Interrupt";
function ky(e) {
	return Ry("Effect.evaluate: Not implemented");
}
var Ay = (e) => ({
	...oy,
	[Qv]: e.op,
	[ey]: e["~effect/Effect/evaluate"] ?? ky,
	[ty]: e[ty],
	[ny]: e[ny],
	[ry]: e[ry]
}), jy = (e) => {
	let t = Ay(e), n = function(e) {
		this[$v] = e;
	};
	return n.prototype = t, function(e) {
		return new n(e);
	};
}, My = (e) => {
	let t = {
		[Xv]: Xv,
		_tag: e.op,
		get [e.prop]() {
			return this[$v];
		},
		...Ay(e),
		toString() {
			return `${e.op}(${kv(this[$v])})`;
		},
		toJSON() {
			return {
				_id: "Exit",
				_tag: e.op,
				[e.prop]: this[$v]
			};
		},
		[ov](e) {
			return cy(e) && e._tag === this._tag && sv(this["~effect/Effect/args"], e["~effect/Effect/args"]);
		},
		[B_]() {
			return W_(Y_(e.op), V_(this[$v]));
		}
	}, n = function(e) {
		this[$v] = e;
	};
	return n.prototype = t, function(e) {
		return new n(e);
	};
}, Ny = /*#__PURE__*/ My({
	op: "Success",
	prop: "value",
	[ey](e) {
		let t = e.getCont(ty);
		return t ? t[ty](this[$v], e, this) : e.yieldWith(this);
	}
}), Py = { key: "effect/Cause/StackTrace" }, Fy = { key: "effect/Cause/InterruptorStackTrace" }, Iy = /*#__PURE__*/ My({
	op: "Failure",
	prop: "cause",
	[ey](e) {
		let t = this[$v], n = !1;
		e.cache.stackFrame && (t = Ty(t, { mapUnsafe: /* @__PURE__ */ new Map([[Py.key, e.cache.stackFrame]]) }), n = !0);
		let r = e.getCont(ny), i = e._interruptedCause;
		if (i && e.interruptible) {
			let a = !1;
			for (; r && e.interruptible;) a ||= Qv in r, r = e.getCont(ny);
			a && (t = _y(t.reasons.filter((e) => e._tag !== "Fail"))), t = by(t, i), n = !0;
		}
		return r ? r[ny](t, e, n ? void 0 : this) : e.yieldWith(n ? Iy(t) : this);
	}
}), Ly = (e) => Iy(Sy(e)), Ry = (e) => Iy(wy(e)), zy = /*#__PURE__*/ jy({
	op: "WithFiber",
	[ey](e) {
		return this[$v](e);
	}
}), By = /*#__PURE__*/ function() {
	class e extends globalThis.Error {}
	let t = /*#__PURE__*/ Ay({
		op: "YieldableError",
		[ey]() {
			return Ly(this);
		}
	});
	return delete t.toString, Object.assign(e.prototype, t), e;
}(), Vy = /*#__PURE__*/ function() {
	let e = /*#__PURE__*/ Symbol.for("effect/Data/Error/plainArgs");
	return class extends By {
		constructor(t) {
			super(t?.message, t?.cause ? { cause: t.cause } : void 0), t && (T_(this, t), Object.defineProperty(this, e, {
				value: t,
				enumerable: !1
			}));
		}
		toJSON() {
			return {
				...this[e],
				...this
			};
		}
	};
}(), Hy = (e) => {
	class t extends Vy {
		_tag = e;
	}
	return t.prototype.name = e, t;
}, Uy = "~effect/Cause/NoSuchElementError", Wy = class extends (/*#__PURE__*/ Hy("NoSuchElementError")) {
	[Uy] = Uy;
	constructor(e) {
		super({ message: e });
	}
}, Gy = "~effect/Cause/Done", Ky = (e) => R_(e, Gy), qy = {
	[Gy]: Gy,
	_tag: "Done",
	value: void 0
}, Jy = (e) => e === void 0 ? qy : {
	[Gy]: Gy,
	_tag: "Done",
	value: e
}, Yy = /*#__PURE__*/ Ly(qy), Xy = (e) => e === void 0 ? Yy : Ly(Jy(e)), Zy = (e) => Ay({
	op: e.label,
	[ey]: e.evaluate
}), Qy = "~effect/Option", $y = {
	[Qy]: { _A: (e) => e },
	...ay,
	[Symbol.iterator]() {
		return new qv(this);
	}
}, eb = /*#__PURE__*/ Object.defineProperty(/*#__PURE__*/ Object.assign(/*#__PURE__*/ Object.create($y), {
	_tag: "Some",
	_op: "Some",
	[ov](e) {
		return rb(e) && ab(e) && sv(this.value, e.value);
	},
	[B_]() {
		return W_(V_(this._tag))(V_(this.value));
	},
	toString() {
		return `some(${kv(this.value)})`;
	},
	toJSON() {
		return {
			_id: "Option",
			_tag: this._tag,
			value: Vv(this.value)
		};
	}
}), "valueOrUndefined", { get() {
	return this.value;
} }), tb = /*#__PURE__*/ V_("None"), nb = /*#__PURE__*/ Object.assign(/*#__PURE__*/ Object.create($y), {
	_tag: "None",
	_op: "None",
	valueOrUndefined: void 0,
	[ov](e) {
		return rb(e) && ib(e);
	},
	[B_]() {
		return tb;
	},
	toString() {
		return "none()";
	},
	toJSON() {
		return {
			_id: "Option",
			_tag: this._tag
		};
	}
}), rb = (e) => R_(e, Qy), ib = (e) => e._tag === "None", ab = (e) => e._tag === "Some", ob = /*#__PURE__*/ Object.create(nb), sb = function(e) {
	this.value = e;
};
sb.prototype = eb;
var cb = (e) => new sb(e), lb = "~effect/Result", ub = {
	[lb]: {
		/* v8 ignore next 2 */
		_A: (e) => e,
		_E: (e) => e
	},
	...ay,
	[Symbol.iterator]() {
		return new qv(this);
	}
}, db = /*#__PURE__*/ Object.assign(/*#__PURE__*/ Object.create(ub), {
	_tag: "Success",
	_op: "Success",
	[ov](e) {
		return pb(e) && hb(e) && sv(this.success, e.success);
	},
	[B_]() {
		return W_(V_(this._tag))(V_(this.success));
	},
	toString() {
		return `success(${kv(this.success)})`;
	},
	toJSON() {
		return {
			_id: "Result",
			_tag: this._tag,
			success: Vv(this.success)
		};
	}
}), fb = /*#__PURE__*/ Object.assign(/*#__PURE__*/ Object.create(ub), {
	_tag: "Failure",
	_op: "Failure",
	[ov](e) {
		return pb(e) && mb(e) && sv(this.failure, e.failure);
	},
	[B_]() {
		return W_(V_(this._tag))(V_(this.failure));
	},
	toString() {
		return `failure(${kv(this.failure)})`;
	},
	toJSON() {
		return {
			_id: "Result",
			_tag: this._tag,
			failure: Vv(this.failure)
		};
	}
}), pb = (e) => R_(e, lb), mb = (e) => e._tag === "Failure", hb = (e) => e._tag === "Success", gb = function(e) {
	this.failure = e;
};
gb.prototype = fb;
var _b = (e) => new gb(e), vb = function(e) {
	this.success = e;
};
vb.prototype = db;
var yb = (e) => new vb(e);
// ../../node_modules/.pnpm/effect@4.1.5_patch_hash=14a7acd734809d8dddbf2c19c4ec01fdd2ffae60a612de42b5ed29860216052a/node_modules/effect/dist/Order.js
function bb(e) {
	return (t, n) => t === n ? 0 : e(t, n);
}
var xb = /*#__PURE__*/ bb((e, t) => e < t ? -1 : 1), Sb = /*#__PURE__*/ bb((e, t) => globalThis.Number.isNaN(e) && globalThis.Number.isNaN(t) ? 0 : globalThis.Number.isNaN(e) ? -1 : globalThis.Number.isNaN(t) ? 1 : e < t ? -1 : 1), Cb = /*#__PURE__*/ R(2, (e, t) => bb((n, r) => e(t(n), t(r)))), wb = (e) => R(2, (t, n) => e(t, n) === -1), Tb = (e) => R(2, (t, n) => e(t, n) === 1), Eb = (e) => R(2, (t, n) => e(t, n) !== 1), Db = (e) => R(2, (t, n) => e(t, n) !== -1), Ob = () => ob, kb = cb, Ab = rb, jb = ib, Mb = ab, Nb = /*#__PURE__*/ R(2, (e, { onNone: t, onSome: n }) => jb(e) ? t() : n(e.value)), Pb = /*#__PURE__*/ R(2, (e, t) => jb(e) ? t() : e.value), Fb = (e) => e == null ? Ob() : kb(e), Ib = (e) => (...t) => {
	try {
		return kb(e(...t));
	} catch {
		return Ob();
	}
}, Lb = /*#__PURE__*/ R(2, (e, t) => {
	if (Mb(e)) return e.value;
	throw t();
}), Rb = /*#__PURE__*/ R(2, (e, t) => jb(e) ? Ob() : kb(t(e.value))), zb = /*#__PURE__*/ R(2, (e, t) => jb(e) ? Ob() : t(e.value)), Bb = /*#__PURE__*/ R(2, (e, t) => jb(e) ? Ob() : Fb(t(e.value))), Vb = /*#__PURE__*/ R(2, (e, t) => jb(e) ? Ob() : t(e.value) ? kb(e.value) : Ob()), Hb = "~effect/Context/Service", Ub = function() {
	function e() {}
	let t = e;
	Object.setPrototypeOf(t, Wb);
	let n = (e, n) => (t.key = e, n?.defaultValue && (t[Kb] = Kb, t.defaultValue = n.defaultValue), n?.make && (t.make = n.make), n?.fiberCached && Gb.add(e), t);
	return arguments.length > 0 ? n(arguments[0], arguments[1]) : n;
}, Wb = {
	[Hb]: Hb,
	.../*#__PURE__*/ Zy({
		label: "Service",
		evaluate(e) {
			return Ny(px(e.context, this));
		}
	}),
	toJSON() {
		return {
			_id: "Service",
			key: this.key
		};
	},
	of(e) {
		return e;
	},
	context(e) {
		return cx(this, e);
	},
	use(e) {
		return zy((t) => e(px(t.context, this)));
	},
	useSync(e) {
		return zy((t) => Ny(e(px(t.context, this))));
	}
}, Gb = /*#__PURE__*/ new Set(), Kb = "~effect/Context/Reference", qb = "~effect/Context", Jb = 8, Yb = (e, t, n, r, i) => {
	let a = Object.create(nx);
	return a.cacheRoot = e ?? a, a.base = t, a.overlay = n, a.depth = r, a._flat = void 0, a.baseHits = 0, a.maxDepth = i, a;
}, Xb = (e, t) => {
	t && (Xb(e, t.parent), e.set(t.key, t.value));
}, Zb = (e) => {
	if (e._flat) return e._flat;
	if (!e.overlay) return e._flat = e.base;
	let t = new Map(e.base);
	return Xb(t, e.overlay), e._flat = t;
}, Qb = (e, t) => {
	let n = new Map(e.mapUnsafe);
	return t(n), Yb(void 0, n, void 0, 0, e.maxDepth);
}, $b = /*#__PURE__*/ Symbol(), ex = (e, t) => {
	let n = e;
	for (let e = n.overlay; e; e = e.parent) if (e.key === t) return e.value;
	let r = n.base.get(t);
	return r === void 0 && !n.base.has(t) ? $b : (n.overlay && ++n.baseHits >= n.base.size && n.baseHits >= Jb && (n.base = Zb(n), n.overlay = void 0, n.depth = 0), r);
}, tx = (e, t) => {
	let n = t?.maxDepth;
	return Yb(void 0, e, void 0, 0, Number.isInteger(n) && n >= 0 ? n : 8);
}, nx = {
	get mapUnsafe() {
		return Zb(this);
	},
	...ay,
	[qb]: { _Services: (e) => e },
	toJSON() {
		return {
			_id: "Context",
			services: Array.from(this.mapUnsafe).map(([e, t]) => ({
				key: e,
				value: t
			}))
		};
	},
	[ov](e) {
		if (!ix(e)) return !1;
		let t = this.mapUnsafe, n = e.mapUnsafe;
		if (t.size !== n.size) return !1;
		for (let [e, r] of t) if (!n.has(e) || !sv(r, n.get(e))) return !1;
		return !0;
	},
	[B_]() {
		return J_(this.mapUnsafe.size);
	}
}, rx = (e, t) => e.cacheRoot === t.cacheRoot, ix = (e) => R_(e, qb), ax = (e) => !!e[Kb], ox = () => sx, sx = /*#__PURE__*/ tx(/*#__PURE__*/ new Map()), cx = (e, t) => tx(/* @__PURE__ */ new Map([[e.key, t]])), lx = /*#__PURE__*/ R(3, (e, t, n) => ux(e, t.key, n)), ux = (e, t, n) => {
	let r = e, i = Gb.has(t) ? void 0 : r.cacheRoot;
	if (r.depth >= r.maxDepth) {
		let e = new Map(r._flat ?? r.base);
		return r._flat || Xb(e, r.overlay), e.set(t, n), Yb(i, e, void 0, 0, r.maxDepth);
	}
	return Yb(i, r.base, {
		key: t,
		value: n,
		parent: r.overlay
	}, r.depth + 1, r.maxDepth);
}, dx = /*#__PURE__*/ R(2, (e, t) => fx(e, t.key)), fx = (e, t) => {
	let n = ex(e, t);
	return n === $b ? void 0 : n;
}, px = /* @__PURE__ */ R(2, (e, t) => {
	let n = ex(e, t.key);
	if (n === $b) {
		if (ax(t)) return hx(t);
		throw gx(t);
	}
	return n;
}), mx = "~effect/Context/defaultValue", hx = (e) => mx in e ? e[mx] : e[mx] = e.defaultValue(), gx = (e) => {
	let t = /* @__PURE__ */ Error(`Service not found${e.key ? `: ${String(e.key)}` : ""}`);
	if (t.stack) {
		let e = t.stack.split("\n");
		e.splice(1, 3), t.stack = e.join("\n");
	}
	return t;
}, _x = /*#__PURE__*/ R(2, (e, t) => e.mapUnsafe.size === 0 ? t : t.mapUnsafe.size === 0 ? e : Qb(e, (e) => t.mapUnsafe.forEach((t, n) => e.set(n, t)))), vx = (...e) => {
	let t = /* @__PURE__ */ new Map();
	for (let n = 0; n < e.length; n++) e[n].mapUnsafe.forEach((e, n) => {
		t.set(n, e);
	});
	return tx(t);
}, yx = Ub, bx = "~effect/Duration", xx = /*#__PURE__*/ BigInt(0), Sx = /*#__PURE__*/ BigInt(1), Cx = /*#__PURE__*/ BigInt(2), wx = /*#__PURE__*/ BigInt(10), Tx = /*#__PURE__*/ BigInt(1e3), Ex = /*#__PURE__*/ BigInt(1e6), Dx = /*#__PURE__*/ BigInt(1e9), Ox = /*#__PURE__*/ BigInt(6e10), kx = /*#__PURE__*/ BigInt(36e11), Ax = /*#__PURE__*/ BigInt(864e11), jx = /*#__PURE__*/ BigInt(6048e11), Mx = (e) => BigInt(Math.sign(e) * Math.round(Math.abs(e))), Nx = (e) => Number.isInteger(e) ? BigInt(e) * Ex : Mx(e * 1e6), Px = (e) => Jx(Number.isFinite(e) ? Mx(e) : e), Fx = (e, t) => {
	let n = Number(e);
	if (Number.isFinite(n)) return n / t;
	let r = BigInt(t);
	return Number(e / r) + Number(e % r) / t;
}, Ix = (e, t) => {
	let n = e.indexOf(".");
	if (n === -1) return BigInt(e) * t;
	let r = e[0] === "-", i = e.slice(n + 1), a = wx ** BigInt(i.length), o = (BigInt(e.slice(+!!r, n)) * a + BigInt(i)) * t;
	return Lx(r ? -o : o, a);
}, Lx = (e, t) => {
	let n = e < xx ? -e : e, r = n / t + (n % t * Cx >= t ? Sx : xx);
	return e < xx ? -r : r;
}, Rx = (e, t) => {
	let n = Number(e) * t;
	if (!Number.isFinite(n)) return Jx(n);
	let r = Ix(e, BigInt(t) * Ex);
	return Jx(Number.isInteger(n) && BigInt(n) * Ex === r ? n : r);
}, zx = /^(-?\d+(?:\.\d+)?)\s+(nanos?|micros?|millis?|seconds?|minutes?|hours?|days?|weeks?)$/, Bx = (e) => {
	switch (typeof e) {
		case "number": return tS(e);
		case "bigint": return eS(e);
		case "string": {
			if (e === "Infinity") return Qx;
			if (e === "-Infinity") return $x;
			let t = zx.exec(e);
			if (!t) break;
			let [n, r, i] = t;
			if (i === "nano" || i === "nanos") return eS(Ix(r, Sx));
			if (i === "micro" || i === "micros") return eS(Ix(r, Tx));
			switch (i) {
				case "milli":
				case "millis": return Rx(r, 1);
				case "second":
				case "seconds": return Rx(r, 1e3);
				case "minute":
				case "minutes": return Rx(r, 6e4);
				case "hour":
				case "hours": return Rx(r, 36e5);
				case "day":
				case "days": return Rx(r, 864e5);
				case "week":
				case "weeks": return Rx(r, 6048e5);
			}
			break;
		}
		case "object": {
			if (e === null) break;
			if (bx in e) return e;
			if (Array.isArray(e)) {
				if (e.length !== 2 || !e.every(D_)) return Ux(e);
				if (Number.isNaN(e[0]) || Number.isNaN(e[1])) return Zx;
				if (e[0] === -Infinity || e[1] === -Infinity) return $x;
				if (e[0] === Infinity || e[1] === Infinity) return Qx;
				let t = e[0] * 1e9 + e[1];
				return Number.isFinite(t) && Number.isInteger(e[0]) && Number.isInteger(e[1]) ? Jx(BigInt(e[0]) * Dx + BigInt(e[1])) : Px(t);
			}
			let t = e, n = 0;
			if (t.weeks && (n += t.weeks * 6048e5), t.days && (n += t.days * 864e5), t.hours && (n += t.hours * 36e5), t.minutes && (n += t.minutes * 6e4), t.seconds && (n += t.seconds * 1e3), t.milliseconds && (n += t.milliseconds), !t.microseconds && !t.nanoseconds) {
				if (!Number.isFinite(n)) return Jx(n);
				let e = Hx(t);
				return e === void 0 || BigInt(n) * Ex === e ? Jx(n) : Jx(e);
			}
			let r = n * 1e6 + (t.microseconds ?? 0) * 1e3 + (t.nanoseconds ?? 0), i = Number.isFinite(r) ? Hx(t) : void 0;
			return i === void 0 ? Px(r) : Jx(i);
		}
	}
	return Ux(e);
}, Vx = (e) => !e || Number.isInteger(e), Hx = (e) => {
	if (!Vx(e.weeks) || !Vx(e.days) || !Vx(e.hours) || !Vx(e.minutes) || !Vx(e.seconds) || !Vx(e.milliseconds) || !Vx(e.microseconds) || !Vx(e.nanoseconds)) return;
	let t = xx;
	return e.weeks && (t += BigInt(e.weeks) * jx), e.days && (t += BigInt(e.days) * Ax), e.hours && (t += BigInt(e.hours) * kx), e.minutes && (t += BigInt(e.minutes) * Ox), e.seconds && (t += BigInt(e.seconds) * Dx), e.milliseconds && (t += BigInt(e.milliseconds) * Ex), e.microseconds && (t += BigInt(e.microseconds) * Tx), e.nanoseconds && (t += BigInt(e.nanoseconds)), t;
}, Ux = (e) => {
	throw Error(`Invalid Input: ${e}`);
}, Wx = {
	_tag: "Millis",
	millis: 0
}, Gx = { _tag: "Infinity" }, Kx = { _tag: "NegativeInfinity" }, qx = {
	[bx]: bx,
	[B_]() {
		switch (this.value._tag) {
			case "Millis": return V_(Nx(this.value.millis));
			case "Nanos": return V_(this.value.nanos);
			default: return Z_(this.value);
		}
	},
	[ov](e) {
		return Yx(e) && lS(this, e);
	},
	toString() {
		switch (this.value._tag) {
			case "Infinity": return "Infinity";
			case "NegativeInfinity": return "-Infinity";
			case "Nanos": return `${this.value.nanos} nanos`;
			case "Millis": return `${this.value.millis} millis`;
		}
	},
	toJSON() {
		switch (this.value._tag) {
			case "Millis": return {
				_id: "Duration",
				_tag: "Millis",
				millis: this.value.millis
			};
			case "Nanos": return {
				_id: "Duration",
				_tag: "Nanos",
				nanos: String(this.value.nanos)
			};
			case "Infinity": return {
				_id: "Duration",
				_tag: "Infinity"
			};
			case "NegativeInfinity": return {
				_id: "Duration",
				_tag: "NegativeInfinity"
			};
		}
	},
	[Bv]() {
		return this.toJSON();
	},
	pipe() {
		return n_(this, arguments);
	}
}, Jx = (e) => {
	let t = Object.create(qx);
	return t.value = typeof e == "number" ? isNaN(e) || e === 0 || Object.is(e, -0) ? Wx : Number.isFinite(e) ? Number.isInteger(e) ? {
		_tag: "Millis",
		millis: e
	} : {
		_tag: "Nanos",
		nanos: Nx(e)
	} : e > 0 ? Gx : Kx : e === xx ? Wx : {
		_tag: "Nanos",
		nanos: e
	}, t;
}, Yx = (e) => R_(e, bx), Xx = (e) => e.value._tag !== "Infinity" && e.value._tag !== "NegativeInfinity", Zx = /*#__PURE__*/ Jx(0), Qx = /*#__PURE__*/ Jx(Infinity), $x = /*#__PURE__*/ Jx(-Infinity), eS = (e) => Jx(e), tS = (e) => Jx(e), nS = (e) => Jx(e * 1e3), rS = (e) => Jx(e * 6e4), iS = (e) => oS(Bx(e), {
	onMillis: a_,
	onNanos: (e) => Fx(e, 1e6),
	onInfinity: () => Infinity,
	onNegativeInfinity: () => -Infinity
}), aS = (e) => {
	let t = Bx(e);
	switch (t.value._tag) {
		case "Infinity":
		case "NegativeInfinity": throw Error("Cannot convert infinite duration to nanos");
		case "Nanos": return t.value.nanos;
		case "Millis": return Nx(t.value.millis);
	}
}, oS = /*#__PURE__*/ R(2, (e, t) => {
	switch (e.value._tag) {
		case "Millis": return t.onMillis(e.value.millis);
		case "Nanos": return t.onNanos(e.value.nanos);
		case "Infinity": return t.onInfinity();
		case "NegativeInfinity": return (t.onNegativeInfinity ?? t.onInfinity)();
	}
}), sS = /*#__PURE__*/ R(3, (e, t, n) => e.value._tag === "Infinity" || e.value._tag === "NegativeInfinity" || t.value._tag === "Infinity" || t.value._tag === "NegativeInfinity" ? n.onInfinity(e, t) : e.value._tag === "Millis" ? t.value._tag === "Millis" ? n.onMillis(e.value.millis, t.value.millis) : n.onNanos(aS(e), t.value.nanos) : n.onNanos(e.value.nanos, aS(t))), cS = (e, t) => sS(e, t, {
	onMillis: (e, t) => e === t,
	onNanos: (e, t) => e === t,
	onInfinity: (e, t) => e.value._tag === t.value._tag
}), lS = /*#__PURE__*/ R(2, (e, t) => cS(e, t)), uS = (e) => e.length > 0, dS = (e) => e > 0 ? Math.floor(e) : 0, fS = yb, pS = _b, mS = mb, hS = globalThis.Array, gS = (e) => hS.isArray(e) ? e : hS.from(e), _S = /*#__PURE__*/ R(2, (e, t) => [...e, t]), vS = /*#__PURE__*/ R(2, (e, t) => gS(e).concat(gS(t)));
hS.isArray;
var yS = uS, bS = uS, xS = (e) => e[e.length - 1], SS = () => [], CS = (e) => [e], wS = /*#__PURE__*/ R(2, (e, t) => e.map(t)), TS = /*#__PURE__*/ yx("effect/Scheduler", {
	fiberCached: !0,
	defaultValue: () => new AS()
}), ES = (e) => {
	let t = !1;
	return Promise.resolve().then(() => {
		t || e();
	}), () => {
		t = !0;
	};
}, DS = "setImmediate" in globalThis ? (e) => {
	let t = globalThis.setImmediate(e);
	return () => globalThis.clearImmediate(t);
} : (e) => {
	let t = setTimeout(e, 0);
	return () => clearTimeout(t);
}, OS = (e) => {
	try {
		return DS(e);
	} catch {
		return ES(e);
	}
}, kS = class {
	buckets = [];
	scheduleTask(e, t) {
		let n = this.buckets, r = n.length, i, a = 0;
		for (; a < r && !(n[a][0] > t); a++) i = n[a];
		i && i[0] === t ? i[1].push(e) : a === r ? n.push([t, [e]]) : n.splice(a, 0, [t, [e]]);
	}
	drain() {
		let e = this.buckets;
		return this.buckets = [], e;
	}
}, AS = class {
	executionMode;
	setImmediate;
	constructor(e = "async", t) {
		this.executionMode = e, this.setImmediate = t ?? (e === "sync" ? ES : OS);
	}
	shouldYield(e) {
		return e.currentOpCount >= e.cache.maxOpsBeforeYield;
	}
	makeDispatcher() {
		return new jS(this.setImmediate);
	}
}, jS = class {
	tasks = /*#__PURE__*/ new kS();
	running = void 0;
	setImmediate;
	constructor(e = OS) {
		this.setImmediate = e;
	}
	scheduleTask(e, t) {
		this.tasks.scheduleTask(e, t), this.running === void 0 && (this.running = this.setImmediate(this.afterScheduled));
	}
	afterScheduled = () => {
		this.running = void 0, this.runTasks();
	};
	runTasks() {
		let e = this.tasks.drain();
		for (let t = 0; t < e.length; t++) {
			let n = e[t][1];
			for (let e = 0; e < n.length; e++) n[e]();
		}
	}
	flush() {
		for (; this.tasks.buckets.length > 0;) this.running !== void 0 && (this.running(), this.running = void 0), this.runTasks();
	}
}, MS = /*#__PURE__*/ yx("effect/Scheduler/MaxOpsBeforeYield", {
	fiberCached: !0,
	defaultValue: () => 2048
}), NS = /*#__PURE__*/ yx("effect/Scheduler/PreventSchedulerYield", {
	fiberCached: !0,
	defaultValue: () => !1
}), PS = Hy, FS = /*#__PURE__*/ (/* @__PURE__ */ new Uint8Array(256)).fill(255);
for (let e = 0; e < 16; e++) FS[/*#__PURE__*/ "0123456789abcdef".charCodeAt(e)] = e, FS[/*#__PURE__*/ "0123456789ABCDEF".charCodeAt(e)] = e;
// ../../node_modules/.pnpm/effect@4.1.5_patch_hash=14a7acd734809d8dddbf2c19c4ec01fdd2ffae60a612de42b5ed29860216052a/node_modules/effect/dist/Tracer.js
var IS = "effect/Tracer/ParentSpan", LS = "effect/Tracer", RS = "effect/Metric/FiberRuntimeMetrics", zS = /*#__PURE__*/ yx("effect/References/CurrentStackFrame", {
	fiberCached: !0,
	defaultValue: l_
}), BS = /*#__PURE__*/ yx("effect/References/TracerEnabled", {
	fiberCached: !0,
	defaultValue: s_
}), VS = /*#__PURE__*/ yx("effect/References/CurrentLogAnnotations", { defaultValue: () => ({}) }), HS = /*#__PURE__*/ yx("effect/References/CurrentLogLevel", {
	fiberCached: !0,
	defaultValue: () => "Info"
}), US = /*#__PURE__*/ yx("effect/References/MinimumLogLevel", {
	fiberCached: !0,
	defaultValue: () => "Info"
}), WS = /*#__PURE__*/ yx("effect/References/UnhandledLogLevel", { defaultValue: () => "Error" }), GS = /*#__PURE__*/ yx("effect/References/CurrentLogSpans", { defaultValue: () => [] }), KS = class extends my {
	constructor(e, t = hy) {
		super("Interrupt", t, "Interrupted"), this.fiberId = e;
	}
	toString() {
		return `Interrupt(${this.fiberId})`;
	}
	toJSON() {
		return {
			_tag: "Interrupt",
			fiberId: this.fiberId
		};
	}
	[ov](e) {
		return Oy(e) && this.fiberId === e.fiberId && this.annotations === e.annotations;
	}
	[B_]() {
		return Y_(`${this._tag}:${this.fiberId}`);
	}
}, qS = (e) => new fy([new KS(e)]), JS = (e) => e.reasons.some(Ey), YS = (e) => {
	for (let t = 0; t < e.reasons.length; t++) {
		let n = e.reasons[t];
		if (n._tag === "Fail") return fS(n.error);
	}
	return pS(e);
}, XS = (e) => e.reasons.some(Dy), ZS = (e) => XS(e) && JS(e) ? _y(e.reasons.map((e) => e._tag === "Fail" && !Ky(e.error) ? new Cy(e.error, e.annotations) : e)) : e, QS = (e) => XS(e) ? pS(ZS(e)) : YS(e), $S = (e) => e.reasons.some(Oy), eC = (e) => {
	let t;
	for (let n = 0; n < e.reasons.length; n++) {
		let r = e.reasons[n];
		r._tag === "Interrupt" && (t ??= /* @__PURE__ */ new Set(), r.fiberId !== void 0 && t.add(r.fiberId));
	}
	return t ? fS(t) : pS(e);
}, tC = (e) => e.reasons.length > 0 && e.reasons.every(Oy), nC = /*#__PURE__*/ R(2, (e, t) => {
	let n = !1, r = e.reasons.map((e) => Ey(e) ? (n = !0, new gy(t(e.error), e.annotations)) : e);
	return n ? _y(r) : e;
}), rC = (e) => {
	let t;
	for (let n of e.reasons) {
		if (n._tag === "Fail") return n.error;
		n._tag === "Die" && (t ??= n);
	}
	return t === void 0 ? e.reasons.length > 0 ? new globalThis.Error("All fibers interrupted without error") : new globalThis.Error("Empty cause") : t.defect;
}, iC = (e, t) => {
	let n = [], r = [];
	if (e.reasons.length === 0) return n;
	let i = Gv();
	i !== 0 && Kv(1);
	try {
		for (let i of e.reasons) i._tag === "Interrupt" ? r.push(i) : n.push(aC(i._tag === "Die" ? i.defect : i.error, i.annotations, t));
		if (n.length === 0) {
			let e = /* @__PURE__ */ Error("The fiber was interrupted by:");
			e.name = "InterruptCause", e.stack = uC(e, r);
			let i = new globalThis.Error("All fibers interrupted without error", { cause: e });
			i.name = "InterruptError", i.stack = `${i.name}: ${i.message}`, n.push(aC(i, r[0].annotations, t));
		}
	} finally {
		i !== 0 && Kv(i);
	}
	return n;
}, aC = (e, t, n, r = /* @__PURE__ */ new Set()) => {
	let i = typeof e, a;
	if (e && i === "object") {
		r.add(e);
		let i = e.cause;
		if (a = new globalThis.Error(oC(e), { cause: i !== void 0 && !r.has(i) ? aC(i, void 0, void 0, r) : void 0 }), typeof e.name == "string" && (a.name = e.name), typeof e.stack == "string") a.stack = cC(e.stack, a, t);
		else {
			let e = `${a.name}: ${a.message}`;
			a.stack = t ? lC(e, t) : e;
		}
		n?.includeCauseInStack && (a.stack = pC(a));
		for (let t of Object.keys(e)) t in a || (a[t] = e[t]);
	} else {
		a = new globalThis.Error(e ? i === "string" ? e : Iv(e) : `Unknown error: ${e}`);
		let n = `${a.name}: ${a.message}`;
		a.stack = t ? lC(n, t) : n;
	}
	return a;
}, oC = (e) => {
	if (typeof e.message == "string") return e.message;
	if (typeof e.toString == "function" && e.toString !== Object.prototype.toString && e.toString !== Array.prototype.toString) try {
		return e.toString();
	} catch {}
	return Iv(e);
}, sC = /\((.*)\)/g, cC = (e, t, n) => {
	let r = `${t.name}: ${t.message}`, i = (e.startsWith(r) ? e.slice(r.length) : e).split("\n"), a = [r];
	for (let e = 1; e < i.length && !/Generator\.next|~effect\/(?:Effect|Utils)/.test(i[e]); e++) a.push(i[e]);
	return n ? lC(a.join("\n"), n) : a.join("\n");
}, lC = (e, t) => {
	let n = t?.get(Py.key);
	return n && (e = `${e}\n${dC(n)}`), e;
}, uC = (e, t) => {
	let n = [`${e.name}: ${e.message}`];
	for (let e of t) {
		let t = e.fiberId === void 0 ? "unknown" : `#${e.fiberId}`, r = e.annotations.get(Fy.key);
		n.push(`    at fiber (${t})`), r && n.push(dC(r));
	}
	return n.join("\n");
}, dC = (e) => {
	let t = [], n = e, r = 0;
	for (; n && r < 10;) {
		let e = n.stack();
		if (e) {
			let r = e.matchAll(sC), i = !1;
			for (let [, e] of r) i = !0, t.push(`    at ${n.name} (${e})`);
			i || t.push(`    at ${n.name} (${e.replace(/^at /, "")})`);
		} else t.push(`    at ${n.name}`);
		n = n.parent, r++;
	}
	return t.join("\n");
}, fC = (e) => iC(e).map(pC).join("\n"), pC = (e) => e.cause ? `${e.stack} {\n${mC(e.cause, "  ")}\n}` : e.stack, mC = (e, t) => {
	let n = e.stack.split("\n"), r = `${t}[cause]: ${n[0]}`;
	for (let e = 1, i = n.length; e < i; e++) r += `\n${t}${n[e]}`;
	return e.cause && (r += ` {\n${mC(e.cause, `${t}  `)}\n${t}}`), r;
}, hC = "~effect/Fiber", gC = {
	_A: a_,
	_E: a_
}, _C = { id: 0 }, vC = /*#__PURE__*/ (() => {
	try {
		return globalThis.process?.getBuiltinModule?.("node:async_hooks")?.AsyncResource;
	} catch {
		return;
	}
})(), yC = () => vC === void 0 ? void 0 : new vC("effect/Fiber"), bC = () => globalThis[Ev], xC = class {
	constructor(e, t = !0) {
		this.setContext(e), this.id = ++_C.id, this.currentOpCount = 0, this.interruptible = t, this._stack = [], this._observers = void 0, this._exit = void 0, this._children = void 0, this._interruptedCause = void 0, this._yielded = void 0, this._autoYielded = !1, this._running = !1, this._deferredInterrupt = !1, this._parent = void 0, this._asyncContext = void 0, this.cache.runtimeMetrics?.recordFiberStart(this.context);
	}
	get [hC]() {
		return gC;
	}
	get currentDispatcher() {
		return this._dispatcher ??= this.cache.scheduler.makeDispatcher();
	}
	getRef(e) {
		return px(this.context, e);
	}
	addObserver(e) {
		return this._exit ? (e(this._exit), u_) : (this._observers === void 0 ? this._observers = [e] : this._observers.push(e), () => this.removeObserver(e));
	}
	removeObserver(e) {
		if (this._exit || this._observers === void 0) return;
		let t = this._observers.indexOf(e);
		t >= 0 && this._observers.splice(t, 1);
	}
	interruptUnsafe(e, t) {
		if (this._exit) return;
		let n = qS(e);
		this.cache.stackFrame && (n = Ty(n, cx(Py, this.cache.stackFrame))), t && (n = Ty(n, t)), this._interruptedCause = this._interruptedCause ? by(this._interruptedCause, n) : n, this.interruptible && (this._running ? this._deferredInterrupt = !0 : this.evaluate(FC(this._interruptedCause)));
	}
	pollUnsafe() {
		return this._exit;
	}
	evaluate(e) {
		if (this._exit) return;
		if (this._asyncContext !== void 0) {
			let t = this._asyncContext;
			this._asyncContext = void 0;
			try {
				return t.runInAsyncScope(this.evaluate, this, e);
			} finally {
				t.emitDestroy();
			}
		} else if (this._yielded !== void 0) {
			let e = this._yielded;
			this._yielded = void 0, e();
		}
		let t = this.runLoop(e);
		if (t === iy) {
			this._asyncContext = yC();
			return;
		}
		let n = TC.interruptChildren && TC.interruptChildren(this);
		if (n !== void 0) return this.interruptible = !1, this.evaluate(vw(n, () => t));
		if (this._exit = t, this.cache.runtimeMetrics?.recordFiberEnd(this.context, this._exit), this._parent &&= (this._parent._children?.delete(this), void 0), this._observers !== void 0) {
			let e = this._observers;
			this._observers = void 0;
			for (let n = 0; n < e.length; n++) e[n](t);
		}
		this._stack.length = 0, this._children = void 0, this.context = ox();
		let r = this.cache;
		(r.span !== void 0 || r.stackFrame !== void 0) && (this.cache = {
			...r,
			span: void 0,
			stackFrame: void 0
		});
	}
	runLoop(e) {
		let t = globalThis[Ev];
		globalThis[Ev] = this;
		let n = this._running;
		this._running = !0;
		let r = !1, i = this._autoYielded;
		this._autoYielded = !1;
		let a = e;
		this.currentOpCount = +!!i;
		try {
			for (;;) try {
				this._deferredInterrupt && (this._deferredInterrupt = !1, a = FC(this._interruptedCause)), this.currentOpCount++;
				let e = this.cache;
				if (!i && !r && !e.preventYield && e.scheduler.shouldYield(this) ? (r = !0, a = this.yieldNow(a, 0, !0)) : (i = !1, a = e.tracerContext ? e.tracerContext(a, this) : a[ey](this)), a === iy) {
					let e = this._yielded;
					if ("~effect/Exit" in e) return this._deferredInterrupt = !1, this._yielded = void 0, e;
					if (this._deferredInterrupt) {
						this._yielded = void 0, e();
						continue;
					}
					return iy;
				}
			} catch (e) {
				if (!R_(a, "~effect/Effect/evaluate")) return Ry(`Fiber.runLoop: Not a valid effect: ${String(a)}`);
				a = Ry(e);
			}
		} finally {
			this._running = n, globalThis[Ev] = t;
		}
	}
	getCont(e) {
		if (this._deferredInterrupt) return this._deferredInterrupt = !1, CC;
		for (;;) {
			let t = this._stack.pop();
			if (!t) return;
			let n = t[ry];
			if (n !== void 0) {
				let r = n.call(t, this);
				if (r) return r[e] = r, r;
			}
			if (t[e]) return t;
		}
	}
	succeedWith(e) {
		if (!(++this.currentOpCount & wC - 1)) return Ny(e);
		let t = this.getCont(ty);
		return t ? t[ty](e, this) : this.yieldWith(Ny(e));
	}
	yieldWith(e) {
		return this._yielded = e, iy;
	}
	yieldNow(e, t = 0, n = !1) {
		let r = !1;
		return this.currentDispatcher.scheduleTask(() => {
			r || (this._autoYielded = n, this.evaluate(e));
		}, t), this.yieldWith(() => {
			r = !0;
		});
	}
	children() {
		return this._children ??= /* @__PURE__ */ new Set();
	}
	pipe() {
		return n_(this, arguments);
	}
	setContext(e) {
		let t = this.context;
		if (this.context = e, t !== void 0 && rx(t, e)) return;
		let n = e.cacheRoot, r = n._fiberCache ??= SC(e);
		this.cache?.scheduler !== r.scheduler && (this._dispatcher = void 0), this.cache = r;
	}
	get currentSpanLocal() {
		let e = this.cache.span;
		return e?._tag === "Span" ? e : void 0;
	}
}, SC = (e) => {
	let t = fx(e, LS);
	return {
		scheduler: px(e, TS),
		tracer: t,
		tracerContext: t ? t.context : void 0,
		tracerEnabled: px(e, BS),
		span: fx(e, IS),
		logLevel: px(e, HS),
		minimumLogLevel: px(e, US),
		stackFrame: px(e, zS),
		runtimeMetrics: fx(e, RS),
		maxOpsBeforeYield: px(e, MS),
		preventYield: px(e, NS)
	};
}, CC = {
	[ty](e, t) {
		return FC(t._interruptedCause);
	},
	[ny](e, t) {
		return FC(t._interruptedCause);
	}
}, wC = 32, TC = { interruptChildren: void 0 }, EC = (e) => {
	if (!e.cache.stackFrame) return;
	let t = /* @__PURE__ */ new Map();
	return t.set(Fy.key, e.cache.stackFrame), tx(t);
}, DC = (e) => {
	let t = e;
	return t._exit ? PC(t._exit) : JC((n) => t._exit ? n(PC(t._exit)) : LC(e.addObserver((e) => n(PC(e)))));
}, OC = (e) => JC((t) => {
	let n = e[Symbol.iterator](), r = [], i;
	function a() {
		let e = n.next();
		for (; !e.done;) if (e.value._exit) r.push(e.value._exit), e = n.next();
		else {
			i = e.value.addObserver((e) => {
				r.push(e), a();
			});
			return;
		}
		t(PC(r));
	}
	return a(), LC(() => i?.());
}), kC = (e) => {
	let t = e;
	return t._exit ? t._exit : JC((n) => t._exit ? n(t._exit) : LC(e.addObserver(n)));
}, AC = (e) => JC((t) => {
	let n = Array.from(e);
	if (n.length === 0) return t(PC(SS()));
	let r = Array(n.length), i = SS(), a = () => {
		for (let e = 0; e < i.length; e++) n[e].removeObserver(i[e]);
	}, o = 0, s = !1;
	for (let e = 0; e < n.length && !s; e++) {
		let c = (i) => {
			if (o++, i._tag === "Failure") return s = !0, a(), t(i);
			r[e] = i.value, o === n.length && t(PC(r));
		};
		i.push(c), n[e].addObserver(c);
	}
	return LC(() => {
		s = !0, a();
	});
}), jC = (e) => zy((t) => MC(e, t.id)), MC = /*#__PURE__*/ R((e) => R_(e[0], hC), (e, t, n) => zy((r) => {
	let i = EC(r);
	return i = i && n ? _x(i, n) : i ?? n, e.interruptUnsafe(t, i), _w(DC(e));
})), NC = (e) => zy((t) => {
	let n = EC(t), r = SS();
	for (let i of e) i.interruptUnsafe(t.id, n), r.push(i);
	return _w(OC(r));
}), PC = Ny, FC = Iy, IC = Ly, LC = /*#__PURE__*/ jy({
	op: "Sync",
	[ey](e) {
		let t = this[$v], n = t(), r = e.getCont(ty);
		return r ? r[ty](n, e) : e.yieldWith(Ny(n));
	}
}), RC = /*#__PURE__*/ jy({
	op: "Suspend",
	[ey](e) {
		let t = this[$v];
		return t();
	}
}), zC = /*#__PURE__*/ (/* @__PURE__ */ jy({
	op: "Yield",
	[ey](e) {
		return e.yieldNow(kw, this["~effect/Effect/args"] ?? 0);
	}
}))(0), BC = (e) => PC(kb(e)), VC = /*#__PURE__*/ PC(/*#__PURE__*/ Ob()), HC = (e) => RC(() => FC(e())), UC = (e) => Ry(e), WC = /*#__PURE__*/ PC(void 0), GC = (e) => KC(function(t, n) {
	e(n).then((e) => t(PC(e)), (e) => t(UC(e)));
}, e.length !== 0), KC = /*#__PURE__*/ function() {
	let e = /*#__PURE__*/ Ay({
		op: "Async",
		[ey](e) {
			let t = !1, n = !1, r = this.withSignal ? new AbortController() : void 0, i = this.register.call(e.cache.scheduler, (r) => {
				t || (t = !0, n ? e.evaluate(r) : n = r);
			}, r?.signal);
			return n === !1 ? (n = !0, e.yieldWith(() => {
				t = !0;
			}), r === void 0 && i === void 0 || e._stack.push(qC(() => (t = !0, r?.abort(), i ?? kw))), iy) : n;
		}
	}), t = function(e, t) {
		this.register = e, this.withSignal = t;
	};
	return t.prototype = e, function(e, n) {
		return new t(e, n);
	};
}(), qC = /*#__PURE__*/ jy({
	op: "AsyncFinalizer",
	[ry](e) {
		e.interruptible && (e.interruptible = !1, e._stack.push(MT));
	},
	[ny](e, t) {
		return $S(e) ? vw(cT(Iy(e), this[$v]()), () => FC(e)) : FC(e);
	}
}), JC = (e) => KC(e, e.length >= 2), YC = /*#__PURE__*/ JC(u_), XC = (...e) => {
	if (e.length === 1) {
		let t = e[0];
		return RC(() => nw(t()));
	}
	let [t, n] = e;
	return RC(() => nw(n.call(t.self)));
}, ZC = (e, t) => typeof e == "function" ? e : t.shift().bind(e.self), QC = (e, ...t) => {
	let n = ZC(e, t), r = t.length === 0 ? function() {
		return RC(() => nw(n.apply(this, arguments)));
	} : function() {
		let e = RC(() => nw(n.apply(this, arguments)));
		for (let n = 0; n < t.length; n++) e = t[n](e, ...arguments);
		return e;
	};
	return $C(n.length, r);
}, $C = (e, t) => Object.defineProperty(t, "length", {
	value: e,
	configurable: !0
}), ew = (e, ...t) => {
	let n = ZC(e, t);
	return $C(n.length, t.length === 0 ? function() {
		return tw(() => n.apply(this, arguments));
	} : function() {
		let e = tw(() => n.apply(this, arguments));
		for (let n of t) e = n(e, ...arguments);
		return e;
	});
}, tw = (e) => {
	try {
		let t = e(), n;
		for (;;) {
			let r = t.next(n);
			if (r.done) return PC(r.value);
			let i = r.value;
			if (i && i._tag === "Success") n = i.value;
			else {
				if (i && i._tag === "Failure") return r.value;
				{
					let n = !0;
					return RC(() => n ? (n = !1, vw(r.value, (e) => nw(t, e))) : RC(() => nw(e())));
				}
			}
		}
	} catch (e) {
		return UC(e);
	}
}, nw = /*#__PURE__*/ function() {
	let e = /*#__PURE__*/ Ay({
		op: "Iterator",
		[ty](e, t) {
			let n = this.iterator;
			for (;;) {
				let r = n.next(e);
				if (r.done) return PC(r.value);
				if (!yw(r.value)) return t._stack.push(this), r.value;
				if (r.value._tag === "Failure") return r.value;
				e = r.value.value;
			}
		},
		[ey](e) {
			return this[ty](this.initial, e);
		}
	}), t = function(e, t) {
		this.iterator = e, this.initial = t;
	};
	return t.prototype = e, function(e, n) {
		return new t(e, n);
	};
}(), rw = /*#__PURE__*/ R(2, (e, t) => new ow(e, sw, PC(t))), iw = function(e) {
	return e._stack.push(this), this[$v];
}, aw = /*#__PURE__*/ Ay({
	op: "OnSuccess",
	[ey]: iw
}), ow = function(e, t, n) {
	this[$v] = e, this[ty] = t, this.payload = n;
};
ow.prototype = aw;
var sw = function() {
	return this.payload;
}, cw = function(e, t) {
	return t.succeedWith(this.payload);
}, lw = /*#__PURE__*/ (() => {
	let e = /*#__PURE__*/ Gv();
	if (e === 0) return !1;
	let t = "~effect/Effect/stackProbe", n = { [t]: function() {
		return /* @__PURE__ */ Error();
	} };
	Kv(1);
	let r = /*#__PURE__*/ n[t]();
	return Kv(e), r.stack?.includes("[as " + t + "]") === !0;
})(), uw = function(e, t) {
	let n = this.payload;
	return t.succeedWith(lw ? n(e) : Jv(() => n(e)));
}, dw = function(e) {
	let t = this.payload;
	return t(e);
}, fw = function(e) {
	let t = this.payload;
	return new ow(t(e), cw, e);
}, pw = function(e) {
	return new ow(this.payload, cw, e);
}, mw = (e) => Sw(e, kb), hw = /*#__PURE__*/ R(2, (e, t) => new ow(e, sy(t) ? sw : dw, t)), gw = /*#__PURE__*/ R(2, (e, t) => new ow(e, sy(t) ? pw : fw, t)), _w = (e) => new ow(e, sw, kw), vw = /*#__PURE__*/ R(2, (e, t) => new ow(e, dw, t)), yw = (e) => e[Xv] !== void 0, bw = /*#__PURE__*/ R(2, (e, t) => yw(e) ? e._tag === "Success" ? t(e.value) : e : vw(e, t)), xw = (e) => vw(e, a_), Sw = /*#__PURE__*/ R(2, (e, t) => new ow(e, uw, t)), Cw = /*#__PURE__*/ R(2, (e, t) => yw(e) ? Aw(e, t) : Sw(e, t)), ww = /*#__PURE__*/ R(2, (e, t) => yw(e) ? jw(e, t) : Jw(e, t)), Tw = /*#__PURE__*/ R(2, (e, t) => {
	if (yw(e)) {
		if (e._tag === "Success") return e;
		let n = QS(e.cause);
		return mS(n) ? Iy(n.failure) : t(n.success);
	}
	return qw(e, t);
}), Ew = (e) => Iy(qS(e)), Dw = (e) => e._tag === "Success", Ow = (e) => e._tag === "Failure" ? fS(e.cause) : pS(e), kw = /*#__PURE__*/ Ny(void 0), Aw = /*#__PURE__*/ R(2, (e, t) => e._tag === "Success" ? Ny(t(e.value)) : e), jw = /*#__PURE__*/ R(2, (e, t) => e._tag === "Success" ? Ny(t.onSuccess(e.value)) : Iy(nC(e.cause, t.onFailure))), Mw = /*#__PURE__*/ R(2, (e, t) => Dw(e) ? t : e), Nw = (e) => {
	let t = [];
	for (let n of e) n._tag === "Failure" && t.push(...n.cause.reasons);
	return t.length === 0 ? kw : Iy(_y(t));
}, Pw = /*#__PURE__*/ R(2, (e, t) => zy((n) => {
	let r = n.context, i = t(r);
	return r === i || (n.setContext(i), CT(n, () => {
		n.setContext(r);
	})), e;
})), Fw = () => Iw, Iw = /*#__PURE__*/ zy((e) => PC(e.context)), Lw = (e) => zy((t) => e(t.context)), Rw = /*#__PURE__*/ R(2, (e, t) => yw(e) ? e : Pw(e, _x(t))), zw = function() {
	return arguments.length === 1 ? R(2, (e, t) => Bw(e, arguments[0], t)) : R(3, (e, t, n) => Bw(e, t, n)).apply(this, arguments);
}, Bw = (e, t, n) => Pw(e, lx(t, n)), Vw = /*#__PURE__*/ R(2, (e, t) => vw(t, (t) => t ? mw(e) : VC)), Hw = /*#__PURE__*/ R((e) => sy(e[0]), (e, t) => RT({
	while: s_,
	body: o_(t?.disableYield ? e : vw(e, (e) => zC)),
	step: u_
})), Uw = /*#__PURE__*/ R(2, (e, t) => new Gw(e, t.length === 1 ? t : (e) => t(e))), Ww = /*#__PURE__*/ Ay({
	op: "OnFailure",
	[ey]: iw
}), Gw = function(e, t) {
	this[$v] = e, this[ny] = t;
};
Gw.prototype = Ww;
var Kw = /*#__PURE__*/ R(3, (e, t, n) => Uw(e, (e) => {
	let r = t(e);
	return mS(r) ? FC(r.failure) : n(r.success, e);
})), qw = /*#__PURE__*/ R(2, (e, t) => Kw(e, QS, (e) => t(e))), Jw = /*#__PURE__*/ R(2, (e, t) => Zw(e, {
	onFailure: (e) => FC(nC(e, t.onFailure)),
	onSuccess: (e) => LC(() => t.onSuccess(e))
})), Yw = (e) => e === "Unhandled" ? (...e) => zy((t) => {
	let n = t.getRef(WS);
	return n === void 0 ? WC : TE(n)(...e);
}) : TE(e === !0 ? void 0 : e), Xw = /*#__PURE__*/ R((e) => sy(e[0]), (e, t) => {
	if (!t?.log) return Zw(e, {
		onFailure: (e) => WC,
		onSuccess: (e) => WC
	});
	let n = Yw(t.log);
	return Zw(e, {
		onFailure: (e) => t.message === void 0 ? n(e) : n(t.message, e),
		onSuccess: (e) => WC
	});
}), Zw = /*#__PURE__*/ R(2, (e, t) => new $w(e, t.onSuccess.length === 1 ? t.onSuccess : (e) => t.onSuccess(e), t.onFailure.length === 1 ? t.onFailure : (e) => t.onFailure(e))), Qw = /*#__PURE__*/ Ay({
	op: "OnSuccessAndFailure",
	[ey]: iw
}), $w = function(e, t, n) {
	this[$v] = e, this[ty] = t, this[ny] = n;
};
$w.prototype = Qw;
var eT = (e) => yw(e) ? Ny(e) : tT(e), tT = /*#__PURE__*/ jy({
	op: "Exit",
	[ey](e) {
		return e._stack.push(this), this[$v];
	},
	[ty](e, t, n) {
		return t.succeedWith(n ?? Ny(e));
	},
	[ny](e, t, n) {
		return t.succeedWith(n ?? Iy(e));
	}
}), nT = "~effect/Scope", rT = "~effect/Scope/Closeable", iT = /*#__PURE__*/ Ub("effect/Scope"), aT = (e, t) => zy((n) => (FT(n), oT(e, t) ?? WC)), oT = (e, t) => {
	let n = e.state;
	if (n._tag === "Closed" || (e.state = {
		_tag: "Closed",
		exit: t
	}, e.parent !== void 0 && mT(e.parent, e), n._tag === "Empty")) return;
	if (n.finalizer !== void 0) return sT(n.finalizer, t);
	let r = n.finalizers;
	return r.size === 1 ? sT(r.values().next().value, t) : lT(e, r, t);
}, sT = (e, t) => {
	try {
		return e(t);
	} catch (e) {
		return Ry(e);
	}
}, cT = (e, t) => Dw(e) ? t : Uw(t, (t) => FC(ZS(yy(e.cause, t)))), lT = /*#__PURE__*/ QC(function* (e, t, n) {
	let r = [], i = [], a = Array.from(t), o = bC();
	for (let t = a.length - 1; t >= 0; t--) {
		let [s, c] = a[t];
		e.strategy === "sequential" ? r.push(yield* eT(sT(c, n))) : s !== o && i.push(KT(o, sT(c, n), !0, !0, "inherit"));
	}
	return i.length > 0 && (r = yield* OC(i)), yield* Nw(r);
}), uT = (e, t) => {
	let n = gT(t, e);
	return e.state._tag === "Closed" ? (n.state = e.state, n) : (pT(e, n, (e) => aT(n, e)), n);
}, dT = (e, t) => RC(() => e.state._tag === "Closed" ? t(e.state.exit) : (pT(e, {}, t), WC)), fT = (e, t) => dT(e, o_(t)), pT = (e, t, n) => {
	if (e.state._tag === "Empty") e.state = {
		_tag: "Open",
		finalizerKey: t,
		finalizer: n,
		finalizers: void 0
	};
	else if (e.state._tag === "Open") {
		let r = e.state;
		r.finalizer === void 0 || (r.finalizers = /* @__PURE__ */ new Map([[r.finalizerKey, r.finalizer]]), r.finalizerKey = void 0, r.finalizer = void 0), r.finalizers.set(t, n);
	}
}, mT = (e, t) => {
	if (e.state._tag !== "Open") return;
	let n = e.state;
	n.finalizerKey === t ? e.state = _T : n.finalizers !== void 0 && (n.finalizers.delete(t), n.finalizers.size === 0 && (e.state = _T));
}, hT = (e) => gT(e, void 0), gT = (e = "sequential", t) => ({
	[rT]: rT,
	[nT]: nT,
	strategy: e,
	parent: t,
	state: _T
}), _T = { _tag: "Empty" }, vT = iT, yT = /*#__PURE__*/ zw(iT), bT = (e) => RC(() => {
	let t = hT();
	return wT(e(t), (e) => RC(() => oT(t, e) ?? WC));
}), xT = /*#__PURE__*/ function() {
	let e = /*#__PURE__*/ Ay({
		op: "OnExit",
		[ey](e) {
			return e._stack.push(this), this.effect;
		},
		[ry](e) {
			e.interruptible && this.interruptible !== !0 && (e._stack.push(MT), e.interruptible = !1);
		},
		[ty](e, t, n) {
			n ??= Ny(e);
			let r;
			try {
				r = this.onExit(n);
			} catch (e) {
				r = Ry(e);
			}
			return r ? vw(r, (e) => n) : n;
		},
		[ny](e, t, n) {
			n ??= Iy(e);
			let r;
			try {
				r = this.onExit(n);
			} catch (e) {
				r = Ry(e);
			}
			return r ? vw(cT(n, r), (e) => n) : n;
		}
	}), t = function(e, t, n) {
		this.effect = e, this.onExit = t, this.interruptible = n;
	};
	return t.prototype = e, t;
}(), ST = (e, t, n) => new xT(e, t, n), CT = (e, t) => {
	e._stack.push(new xT(void 0, t, void 0));
}, wT = /*#__PURE__*/ R(2, ST), TT = /*#__PURE__*/ R(3, (e, t, n) => wT(e, (e) => {
	let r = t(e);
	return mS(r) ? WC : n(r.success, e);
})), ET = /*#__PURE__*/ R(2, (e, t) => TT(e, Ow, t)), DT = /*#__PURE__*/ R(3, (e, t, n) => wT(e, (e) => {
	if (e._tag !== "Failure") return WC;
	let r = t(e.cause);
	return mS(r) ? WC : n(r.success, e.cause);
})), OT = /*#__PURE__*/ R(2, (e, t) => DT(eC, t)(e)), kT = /*#__PURE__*/ zy((e) => FC(qS(e.id))), AT = (e) => zy((t) => (t.interruptible && (t.interruptible = !1, t._stack.push(MT)), e)), jT = /*#__PURE__*/ jy({
	op: "SetInterruptible",
	[ry](e) {
		if (e.interruptible = this[$v], e._interruptedCause && e.interruptible) return () => FC(e._interruptedCause);
	}
}), MT = /*#__PURE__*/ jT(!0), NT = /*#__PURE__*/ jT(!1), PT = (e) => {
	if (e.interruptible = !0, e._stack.push(NT), e._interruptedCause) return FC(e._interruptedCause);
}, FT = (e) => {
	let t = e;
	t.interruptible && (t.interruptible = !1, t._stack.push(MT));
}, IT = (e) => zy((t) => t.interruptible ? e : PT(t) ?? e), LT = (e) => zy((t) => t.interruptible ? (t.interruptible = !1, t._stack.push(MT), e(IT)) : e(a_)), RT = /*#__PURE__*/ jy({
	op: "While",
	[ty](e, t) {
		return this[$v].step(e), this["~effect/Effect/args"].while() ? (t._stack.push(this), this[$v].body()) : kw;
	},
	[ey](e) {
		return this["~effect/Effect/args"].while() ? (e._stack.push(this), this[$v].body()) : kw;
	}
}), zT = /*#__PURE__*/ R((e) => typeof e[1] == "function", (e, t, n) => RC(() => {
	let r = VT(n?.concurrency);
	if (r === 1) return BT(e, t, n);
	let i = gS(e), a = i.length;
	if (a === 0) return n?.discard ? WC : PC([]);
	let o = n?.discard ? void 0 : Array(a), s = GT({
		f: t,
		out: o
	}, i, { concurrency: r });
	return s ? rw(s, o) : PC(o);
})), BT = (e, t, n) => RC(() => {
	let r = n?.discard ? void 0 : [], i = e[Symbol.iterator](), a = i.next(), o = 0;
	return rw(RT({
		while: () => !a.done,
		body: () => t(a.value, o++),
		step: (e) => {
			r && r.push(e), a = i.next();
		}
	}), r);
}), VT = (e) => e === "unbounded" ? Infinity : Math.max(1, e ?? 1), HT = () => (e) => {
	let t = e.onItem, n = e.step, r = (e, t, r, a, o) => vw(eT(o), (o) => n(e, t[r], o, r) ?? i(e, t, r + 1, a) ?? WC), i = (e, i, a = 0, o = i.length) => {
		for (; a < o; a++) {
			let s = i[a], c = t(e, s, a);
			if (!yw(c)) return r(e, i, a, o, c);
			let l = n(e, s, c, a);
			if (l) return l._tag === "Failure" ? l : void 0;
		}
	};
	return i;
}, UT = (e) => {
	let t = e.onItem, n = e.step;
	return (e, r, i) => {
		let a = 0, o = i.end ?? r.length, s = i.concurrency, c = !1, l, u, d, f, p, m = (e) => {
			let t = Ry(e);
			return f = t, c = !0, u && u.size > 0 ? vw(AT(NC(Array.from(u))), () => f ?? t) : t;
		}, h = () => {
			let i = !1;
			for (; !f && a < o; a++) {
				let o = r[a], g = p ?? t(e, o, a);
				if (yw(g)) {
					if (f = n(e, o, g, a), f) break;
				} else if (l) {
					p = void 0;
					let t = KT(l, g, !0, !0, "inherit");
					if (t._exit) {
						if (f = n(e, o, t._exit, a), f) break;
						continue;
					}
					u.add(t);
					let r = a;
					if (t.addObserver((a) => {
						u.delete(t);
						try {
							if (f) {
								if (a._tag === "Failure") {
									let e = a.cause.reasons.filter((e) => e._tag !== "Interrupt");
									if (e.length > 0) {
										let t = _y(e);
										f = Iy(f._tag === "Failure" ? ZS(yy(f.cause, t)) : t);
									}
								}
							} else {
								let t = n(e, o, a, r);
								t && (f = t, h());
							}
							if (i) {
								let e = h();
								e && d(e);
							} else c && u.size === 0 && d(f ?? WC);
						} catch (e) {
							d(m(e));
						}
					}), u.size < s) continue;
					i = !0, a++;
					return;
				} else return JC((e) => {
					l = bC(), u = /* @__PURE__ */ new Set(), p = g, d = e;
					let t;
					try {
						t = h();
					} catch (t) {
						return e(m(t));
					}
					return t ? e(t) : RC(() => (f ??= kw, vw(u ? NC(u) : WC, () => f?._tag === "Failure" ? f : WC)));
				});
			}
			if (c = !0, f) {
				if (u && u.size > 0) {
					let e = EC(l);
					u.forEach((t) => t.interruptUnsafe(l.id, e));
					return;
				}
				if (d || f._tag === "Failure") return f;
			} else if (d) {
				if (u) u.size === 0 && d(WC);
				else return kw;
			}
		};
		return h();
	};
}, WT = () => (e) => UT(e), GT = /*#__PURE__*/ UT({
	onItem(e, t, n) {
		return e.f(t, n);
	},
	step(e, t, n, r) {
		if (n._tag === "Failure") return n;
		e.out && (e.out[r] = n.value);
	}
}), KT = (e, t, n = !1, r = !1, i = !1) => {
	let a = e, o = i === "inherit" ? a.interruptible : !i, s = new xC(a.context, o);
	return r || (a.children().add(s), s._parent = a), n ? s.evaluate(t) : (s._asyncContext = yC(), a.currentDispatcher.scheduleTask(() => s.evaluate(t), 0)), s;
}, qT = /*#__PURE__*/ R((e) => sy(e[0]), (e, t) => zy((n) => PC(KT(n, e, t?.startImmediately, !0, t?.uninterruptible)))), JT = (e) => () => zy((t) => t === e ? WC : jC(e)), YT = /*#__PURE__*/ R((e) => sy(e[0]), (e, t, n) => zy((r) => {
	let i = t.state._tag === "Closed" ? new xC(r.context) : KT(r, e, n?.startImmediately, !0, n?.uninterruptible);
	return i._exit || (t.state._tag === "Closed" ? i.interruptUnsafe(r.id, EC(r)) : (pT(t, i, JT(i)), i.addObserver(() => mT(t, i)))), PC(i);
})), XT = (e) => (t, n) => {
	let r = new xC(n?.scheduler ? lx(e, TS, n.scheduler) : e, n?.uninterruptible !== !0);
	if (r.evaluate(t), r._exit) return r;
	if (n?.signal) {
		if (n.signal.aborted) r.interruptUnsafe();
		else {
			let e = () => r.interruptUnsafe();
			n.signal.addEventListener("abort", e, { once: !0 }), r.addObserver(() => n.signal.removeEventListener("abort", e));
		}
	}
	return n?.onFiberStart && n.onFiberStart(r), r;
}, ZT = /*#__PURE__*/ R(2, (e, t) => e._exit ? e : t.state._tag === "Closed" ? (e.interruptUnsafe(e.id), e) : (mT(t, e), pT(t, e, JT(e)), e.addObserver(() => mT(t, e)), e)), QT = (e) => {
	let t = XT(e);
	return (e, n) => {
		let r = t(e, n);
		return n?.onExit && r.addObserver(n.onExit), (e) => r.interruptUnsafe(e);
	};
}, $T = (e) => {
	let t = XT(e);
	return (e) => {
		if (yw(e)) return e;
		let n = new AS("sync"), r = t(e, { scheduler: n });
		return r._dispatcher?.flush(), r._exit ?? Ry(new gE(r));
	};
}, eE = /*#__PURE__*/ $T(/*#__PURE__*/ ox()), tE = (e) => {
	let t = $T(e);
	return (e) => {
		let n = t(e);
		if (n._tag === "Failure") throw rC(n.cause);
		return n.value;
	};
}, nE = /*#__PURE__*/ tE(/*#__PURE__*/ ox()), rE = /*#__PURE__*/ PC(!0), iE = /*#__PURE__*/ PC(!1), aE = class {
	waiters = [];
	scheduled = void 0;
	_isOpen;
	constructor(e) {
		this._isOpen = e;
	}
	scheduleUnsafe(e) {
		if (this.waiters.length === 0) return rE;
		if (this.scheduled === void 0) this.scheduled = this.waiters, e.currentDispatcher.scheduleTask(this.flushScheduled, 0);
		else for (let e = 0; e < this.waiters.length; e++) this.scheduled.push(this.waiters[e]);
		return this.waiters = [], rE;
	}
	flushScheduled = () => {
		if (this.scheduled === void 0) return;
		let e = this.scheduled;
		this.scheduled = void 0;
		for (let t = 0; t < e.length; t++) e[t](kw);
	};
	flushWaiters() {
		let e = this.waiters;
		this.waiters = [], this.flushScheduled();
		for (let t = 0; t < e.length; t++) e[t](kw);
	}
	open = /*#__PURE__*/ zy((e) => this._isOpen ? iE : (this._isOpen = !0, this.scheduleUnsafe(e)));
	release = /*#__PURE__*/ zy((e) => this._isOpen ? iE : this.scheduleUnsafe(e));
	openUnsafe() {
		return !this._isOpen && (this._isOpen = !0, this.flushWaiters(), !0);
	}
	await = /*#__PURE__*/ JC((e) => this._isOpen ? e(WC) : (this.waiters.push(e), LC(() => {
		let t = this.waiters.indexOf(e);
		t === -1 ? this.scheduled !== void 0 && (t = this.scheduled.indexOf(e), t !== -1 && this.scheduled.splice(t, 1)) : this.waiters.splice(t, 1);
	})));
	closeUnsafe() {
		return this._isOpen ? (this._isOpen = !1, !0) : !1;
	}
	close = /*#__PURE__*/ LC(() => this.closeUnsafe());
	whenOpen = (e) => vw(this.await, () => e);
	isOpen() {
		return this._isOpen;
	}
}, oE = (e) => new aE(e ?? !1), sE = /*#__PURE__*/ yx("effect/Clock", { defaultValue: () => new lE() }), cE = 2 ** 31 - 1, lE = class {
	currentTimeMillisUnsafe() {
		return Date.now();
	}
	currentTimeMillis = /*#__PURE__*/ LC(() => this.currentTimeMillisUnsafe());
	currentTimeNanosUnsafe() {
		return fE();
	}
	currentTimeNanos = /*#__PURE__*/ LC(() => this.currentTimeNanosUnsafe());
	monotonicTimeNanosUnsafe() {
		return dE();
	}
	monotonicTimeNanos = /*#__PURE__*/ LC(() => this.monotonicTimeNanosUnsafe());
	sleep(e) {
		return this.sleepMillis(iS(e));
	}
	sleepMillis(e) {
		return e <= 0 ? zC : Number.isFinite(e) ? JC((t) => {
			let n = e > cE ? this.sleepMillis(e - cE) : WC, r = setTimeout(() => t(n), Math.min(e, cE));
			return LC(() => clearTimeout(r));
		}) : YC;
	}
}, uE = /*#__PURE__*/ BigInt(1e6), dE = /*#__PURE__*/ function() {
	let e = globalThis.process?.hrtime;
	if (typeof e?.bigint == "function") return () => e.bigint();
	if (typeof performance < "u" && typeof performance.now == "function") return () => BigInt(Math.round(performance.now() * 1e6));
	let t = /*#__PURE__*/ BigInt(0);
	return () => {
		let e = BigInt(Date.now()) * uE;
		return e > t && (t = e), t;
	};
}(), fE = /*#__PURE__*/ function() {
	let e = /*#__PURE__*/ BigInt(1e9), t;
	return () => {
		let n = dE(), r = BigInt(Date.now()) * uE;
		if (t === void 0) t = r - n;
		else {
			let i = t + n;
			(r > i ? r - i : i - r) > e && (t = r - n);
		}
		return t + n;
	};
}(), pE = "~effect/Cause/IllegalArgumentError", mE = class extends (/*#__PURE__*/ Hy("IllegalArgumentError")) {
	[pE] = pE;
	constructor(e) {
		super({ message: e });
	}
}, hE = "~effect/Cause/AsyncFiberError", gE = class extends (/*#__PURE__*/ Hy("AsyncFiberError")) {
	[hE] = hE;
	constructor(e) {
		super({
			message: "An asynchronous Effect was executed with Effect.runSync",
			fiber: e
		});
	}
}, _E = /*#__PURE__*/ yx("effect/Console", { defaultValue: () => globalThis.console }), vE = /*#__PURE__*/ Tb(/* @__PURE__ */ Cb(Sb, (e) => {
	switch (e) {
		case "All": return -(2 ** 53 - 1);
		case "Fatal": return 5e4;
		case "Error": return 4e4;
		case "Warn": return 3e4;
		case "Info": return 2e4;
		case "Debug": return 1e4;
		case "Trace": return 0;
		case "None": return 2 ** 53 - 1;
	}
})), yE = /*#__PURE__*/ yx("effect/Logger/CurrentLoggers", { defaultValue: () => /* @__PURE__ */ new Set([OE, kE]) }), bE = /*#__PURE__*/ yx("effect/Logger/LogToStderr", { defaultValue: c_ }), xE = {
	"~effect/Logger": {
		_Message: a_,
		_Output: a_
	},
	pipe() {
		return n_(this, arguments);
	}
}, SE = (e) => {
	let t = Object.create(xE);
	return t.log = e, t;
}, CE = (e) => e.replace(/[\s="]/g, "_"), wE = (e, t) => `${CE(e[0])}=${t - e[1]}ms`, TE = (e) => (...t) => {
	let n;
	for (let e = 0, r = t.length; e < r; e++) {
		let r = t[e];
		dy(r) && (n ? t.splice(e, 1) : t = t.slice(0, e).concat(t.slice(e + 1)), n = n ? _y(n.reasons.concat(r.reasons)) : r, e--);
	}
	return n === void 0 && (n = xy), zy((r) => {
		let i = e ?? r.cache.logLevel;
		if (vE(r.cache.minimumLogLevel, i)) return WC;
		let a = r.getRef(sE), o = r.getRef(yE);
		if (o.size > 0) {
			let e = new Date(a.currentTimeMillisUnsafe());
			for (let a of o) a.log({
				cause: n,
				fiber: r,
				date: e,
				logLevel: i,
				message: t
			});
		}
		return WC;
	});
}, EE = {
	bold: "1",
	red: "31",
	green: "32",
	yellow: "33",
	blue: "34",
	cyan: "36",
	white: "37",
	gray: "90",
	black: "30",
	bgBrightRed: "101"
};
EE.gray, EE.blue, EE.green, EE.yellow, EE.red, EE.bgBrightRed, EE.black;
var DE = (e) => `${e.getHours().toString().padStart(2, "0")}:${e.getMinutes().toString().padStart(2, "0")}:${e.getSeconds().toString().padStart(2, "0")}.${e.getMilliseconds().toString().padStart(3, "0")}`, OE = /*#__PURE__*/ SE(({ cause: e, date: t, fiber: n, logLevel: r, message: i }) => {
	let a = Array.isArray(i) ? i.slice() : [i];
	e.reasons.length > 0 && a.push(fC(e));
	let o = t.getTime(), s = n.getRef(GS), c = "";
	for (let e of s) c += ` ${wE(e, o)}`;
	let l = n.getRef(VS);
	Object.keys(l).length > 0 && a.push(l);
	let u = n.getRef(_E);
	(n.getRef(bE) ? u.error : u.log)(`[${DE(t)}] ${r.toUpperCase()} (#${n.id})${c}:`, ...a);
}), kE = /*#__PURE__*/ SE(({ cause: e, fiber: t, logLevel: n, message: r }) => {
	let i = t.getRef(sE), a = t.getRef(VS), o = t.cache.span;
	if (o === void 0 || o._tag === "ExternalSpan" || o.status._tag === "Ended") return;
	let s = {};
	for (let [e, t] of Object.entries(a)) w_(s, e, t);
	s["effect.fiberId"] = t.id, s["effect.logLevel"] = n.toUpperCase(), e.reasons.length > 0 && (s["effect.cause"] = fC(e)), o.event(Hv(Array.isArray(r) && r.length === 1 ? r[0] : r), i.currentTimeNanosUnsafe(), s);
}), AE = cy, jE = Ny, ME = Iy, NE = Ly, PE = kw, FE = Dw, IE = {
	"~effect/Deferred": {
		_A: a_,
		_E: a_
	},
	pipe() {
		return n_(this, arguments);
	}
}, LE = function() {
	this.resumes = void 0, this.effect = void 0;
};
LE.prototype = IE;
var RE = () => new LE(), zE = (e) => JC((t) => e.effect ? t(e.effect) : (e.resumes ??= [], e.resumes.push(t), LC(() => {
	let n = e.resumes;
	if (n === void 0) return;
	let r = n.indexOf(t);
	r >= 0 && n.splice(r, 1);
}))), BE = /* @__PURE__ */ R(2, (e, t) => LC(() => UE(e, t))), VE = /*#__PURE__*/ R(2, (e, t) => BE(e, Iy(t))), HE = /*#__PURE__*/ R(2, (e, t) => VE(e, qS(t))), UE = (e, t) => {
	if (e.effect) return !1;
	if (e.effect = t, e.resumes) {
		let n = e.resumes;
		e.resumes = void 0;
		for (let e = 0; e < n.length; e++) n[e](t);
	}
	return !0;
}, WE = iT, GE = hT, KE = yT, qE = dT, JE = fT, YE = uT, XE = aT, ZE = "~effect/Layer", QE = "~effect/Layer/MemoMap", $E = (e, t) => {
	let n = {
		observers: 0,
		deferred: RE(),
		scope: GE(),
		finalizer: (r) => RC(() => --n.observers > 0 ? WC : (e.map.delete(t), XE(n.scope, r)))
	};
	return n;
}, eD = (e, t) => t.state._tag !== "Closed" && (e.observers++, pT(t, {}, e.finalizer), !0), tD = {
	[ZE]: {
		_ROut: a_,
		_E: a_,
		_RIn: a_
	},
	pipe() {
		return n_(this, arguments);
	}
}, nD = (e) => {
	let t = Object.create(tD);
	return t.build = e, t;
}, rD = (e) => nD((t, n) => {
	let r = YE(n);
	return wT(e(t, r), (e) => e._tag === "Failure" ? XE(r, e) : WC);
}), iD = (e) => {
	let t = rD((n, r) => n.getOrElseMemoize(t, r, e));
	return t;
}, aD = class {
	get [QE]() {
		return QE;
	}
	parent;
	constructor(e) {
		this.parent = e;
	}
	map = /*#__PURE__*/ new Map();
	get(e, t) {
		let n = this.map.get(e);
		return n ? (eD(n, t), n.deferred.effect ?? zE(n.deferred)) : this.parent?.get(e, t);
	}
	getOrElseMemoize(e, t, n) {
		return RC(() => {
			let r;
			return ST(RC(() => {
				let i = this.get(e, t);
				if (i) return i;
				let a = $E(this, e);
				return eD(a, t) ? (r = a.deferred, this.map.set(e, a), n(this, a.scope)) : n(this, t);
			}), (e) => {
				r && UE(r, e);
			});
		});
	}
}, oD = () => new aD(), sD = (e) => new aD(e), cD = class e extends (/*#__PURE__*/ Ub()("effect/Layer/CurrentMemoMap")) {
	static forkOrCreate(t) {
		let n = dx(t, e);
		return n ? sD(n) : oD();
	}
}, lD = /*#__PURE__*/ R(3, (e, t, n) => zw(Sw(RC(() => e.build(t, n)), lx(cD, t)), cD, t)), uD = function() {
	return arguments.length === 1 ? (e) => dD(arguments[0], e) : dD(arguments[0], arguments[1]);
}, dD = (e, t) => fD(Sw(t, (t) => cx(e, t))), fD = (e) => iD((t, n) => KE(e, n)), pD = (e, t, n) => {
	let r = YE(n, "parallel");
	return zT(e, (e) => e.build(t, YE(r, "sequential")), { concurrency: e.length }).pipe(Sw((e) => vx(...e)));
}, mD = (e, t, n) => iD((r, i) => vw(Array.isArray(t) ? pD(t, r, i) : t.build(r, i), (t) => e.build(r, i).pipe(Rw(t), Sw((e) => n(e, t))))), hD = /*#__PURE__*/ R(2, (e, t) => mD(e, t, a_)), gD = /*#__PURE__*/ R(2, (e, t) => mD(e, t, (e, t) => _x(t, e))), _D = Ey, vD = _y, yD = Sy, bD = wy, xD = qS, SD = tC, CD = nC, wD = Wy, TD = Ky, ED = Xy, DD = mE, OD = "~effect/DateTime", kD = "~effect/DateTime/TimeZone", AD = {
	[OD]: OD,
	pipe() {
		return n_(this, arguments);
	},
	[Bv]() {
		return this.toString();
	},
	toJSON() {
		return YD(this).toJSON();
	}
}, jD = {
	...AD,
	_tag: "Utc",
	[B_]() {
		return J_(this.epochMilliseconds);
	},
	[ov](e) {
		return RD(e) && e._tag === "Utc" && this.epochMilliseconds === e.epochMilliseconds;
	},
	toString() {
		return `DateTime.Utc(${YD(this).toJSON()})`;
	}
}, MD = {
	...AD,
	_tag: "Zoned",
	[B_]() {
		return W_(J_(this.epochMilliseconds))(V_(this.zone));
	},
	[ov](e) {
		return RD(e) && e._tag === "Zoned" && this.epochMilliseconds === e.epochMilliseconds && sv(this.zone, e.zone);
	},
	toString() {
		return `DateTime.Zoned(${iO(this)})`;
	}
}, ND = {
	[kD]: kD,
	[Bv]() {
		return this.toString();
	}
};
({ ...ND }), { ...ND };
var PD = {
	value: void 0,
	enumerable: !1,
	writable: !0
}, FD = /*#__PURE__*/ new WeakMap(), ID = (e, t) => ({
	get() {
		return Object.isExtensible(this) ? void 0 : FD.get(this)?.[e];
	},
	set(n) {
		if (Object.isExtensible(this)) {
			for (let e of t) Object.defineProperty(this, e, PD);
			this[e] = n;
		} else {
			let t = FD.get(this);
			t === void 0 && (t = {}, FD.set(this, t)), t[e] = n;
		}
	}
}), LD = [
	"partsUtc",
	"adjustedEpochMilliseconds",
	"partsAdjusted"
];
Object.defineProperty(jD, "partsUtc", ID("partsUtc", ["partsUtc"])), Object.defineProperties(MD, {
	partsUtc: ID("partsUtc", LD),
	adjustedEpochMilliseconds: ID("adjustedEpochMilliseconds", LD),
	partsAdjusted: ID("partsAdjusted", LD)
});
var RD = (e) => R_(e, OD), zD = (e) => e._tag === "Utc", BD = (e) => {
	let t = Object.create(jD);
	return t.epochMilliseconds = e, t;
}, VD = (e) => {
	let t = e.getTime();
	if (Number.isNaN(t)) throw new DD("Invalid date");
	return BD(t);
}, HD = (e) => {
	if (RD(e)) return e;
	if (e instanceof Date) return VD(e);
	if (typeof e == "object") {
		if ("epochMilliseconds" in e) return VD(new Date(e.epochMilliseconds));
		let t = /* @__PURE__ */ new Date(0);
		return tO(t, e), VD(t);
	}
	return typeof e == "string" && !KD(e) && !UD.test(e) ? VD(/* @__PURE__ */ new Date(e + "Z")) : VD(new Date(e));
}, UD = /^(?:[+-]\d{6}|\d{4})(?:-\d{2}(?:-\d{2})?)?$/, WD = (e) => {
	let t = e.indexOf("(");
	if (t === -1) return e;
	let n = e.slice(0, t) + " ", r = 1;
	for (let i = t + 1; i < e.length; i++) {
		let t = e[i];
		t === "(" ? r++ === 0 && (n += " ") : r === 0 ? n += t : t === ")" && r--;
	}
	return n;
}, GD = /\+|(?<![a-z\d])-|[ap]m-|\d:\D*\d+(?:\.\d+)?-/i, KD = (e) => {
	let t = WD(e).trimEnd();
	if (t.endsWith("]")) return !0;
	let n = t.search(/\d/);
	if (n === -1) return !1;
	let r = t.slice(n);
	return GD.test(r) || /(?:^|[^a-z])(?:z|gmt|utc?|[ecmp][sd]t)(?![a-z])/i.test(r);
}, qD = /*#__PURE__*/ Ib(HD), JD = (e) => BD(e.epochMilliseconds), YD = (e) => new Date(e.epochMilliseconds), XD = (e) => {
	if (e._tag === "Utc") return new Date(e.epochMilliseconds);
	if (e.zone._tag === "Offset") return new Date(e.epochMilliseconds + e.zone.offset);
	if (e.adjustedEpochMilliseconds !== void 0) return new Date(e.adjustedEpochMilliseconds);
	let t = !1, n = e.zone.format.formatToParts(e.epochMilliseconds).filter((e) => e.type === "era" ? (t = e.value === "BC", !1) : e.type !== "literal"), r = Number(n[2].value), i = /* @__PURE__ */ new Date(0);
	return i.setUTCFullYear(t ? 1 - r : r, Number(n[0].value) - 1, Number(n[1].value)), i.setUTCHours(Number(n[3].value), Number(n[4].value), Number(n[5].value), n[6]?.type === "fractionalSecond" ? Number(n[6].value) : (e.epochMilliseconds % 1e3 + 1e3) % 1e3), e.adjustedEpochMilliseconds = i.getTime(), i;
}, ZD = (e) => XD(e).getTime() - eO(e), QD = (e) => {
	let t = Math.abs(e), n = Math.floor(t / 36e5), r = Math.round(t % 36e5 / 6e4);
	return r === 60 && (n += 1, r = 0), `${e < 0 ? "-" : "+"}${String(n).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
}, $D = (e) => QD(ZD(e)), eO = (e) => e.epochMilliseconds, tO = (e, t) => {
	if ((t.year !== void 0 || t.month !== void 0 || t.day !== void 0) && e.setUTCFullYear(t.year ?? e.getUTCFullYear(), t.month === void 0 ? e.getUTCMonth() : t.month - 1, t.day ?? e.getUTCDate()), t.weekDay !== void 0) {
		let n = t.weekDay - e.getUTCDay();
		e.setUTCDate(e.getUTCDate() + n);
	}
	t.hour !== void 0 && e.setUTCHours(t.hour), t.minute !== void 0 && e.setUTCMinutes(t.minute), t.second !== void 0 && e.setUTCSeconds(t.second), t.millisecond !== void 0 && e.setUTCMilliseconds(t.millisecond);
}, nO = (e) => YD(e).toISOString(), rO = (e) => {
	let t = XD(e);
	return e._tag === "Utc" ? t.toISOString() : `${t.toISOString().slice(0, -1)}${$D(e)}`;
}, iO = (e) => e.zone._tag === "Offset" ? rO(e) : `${rO(e)}[${e.zone.id}]`;
globalThis.String;
var aO = /*#__PURE__*/ R(2, (e, t) => Kw(e, lO, (e) => t(e))), oO = (e) => e.reasons.some(sO), sO = (e) => e._tag === "Fail" && TD(e.error), cO = (e) => {
	let t, n = !1;
	for (let r of e.reasons) sO(r) ? t ??= r.error : r._tag !== "Interrupt" && (n = !0);
	return t === void 0 ? pS(e) : n ? pS(vD(e.reasons.filter((e) => !sO(e)))) : fS(t);
}, lO = (e) => {
	let t = cO(e);
	return mS(t) ? t : fS(t.success.value);
}, uO = (e) => {
	let t = cO(e);
	return mS(t) ? ME(t.failure) : jE(t.success.value);
}, dO = "~effect/MutableHashMap", fO = {
	[dO]: dO,
	[Symbol.iterator]() {
		return this.backing[Symbol.iterator]();
	},
	toString() {
		return `MutableHashMap(${kv(Array.from(this))})`;
	},
	toJSON() {
		return {
			_id: "MutableHashMap",
			values: Vv(Array.from(this))
		};
	},
	[Bv]() {
		return this.toJSON();
	},
	pipe() {
		return n_(this, arguments);
	}
}, pO = () => {
	let e = Object.create(fO);
	return e.backing = /* @__PURE__ */ new Map(), e.buckets = /* @__PURE__ */ new Map(), e;
}, mO = /*#__PURE__*/ R(2, (e, t) => {
	if (e.backing.has(t)) return kb(e.backing.get(t));
	if (hO(t)) return Ob();
	let n = V_(t), r = e.buckets.get(n);
	return r === void 0 ? Ob() : gO(e, r, t);
}), hO = (e) => typeof e != "object" && typeof e != "function", gO = (e, t, n) => {
	for (let r = 0, i = t.length; r < i; r++) if (sv(n, t[r])) {
		let n = t[r];
		return kb(e.backing.get(n));
	}
	return Ob();
}, _O = /*#__PURE__*/ R(3, (e, t, n) => {
	if (e.backing.has(t) || hO(t)) return e.backing.set(t, n), e;
	let r = V_(t), i = e.buckets.get(r);
	if (i === void 0) return e.buckets.set(r, [t]), e.backing.set(t, n), e;
	let a = vO(i, t);
	return a === void 0 && (i.push(t), a = t), e.backing.set(a, n), e;
}), vO = (e, t) => {
	for (let n = 0, r = e.length; n < r; n++) if (sv(t, e[n])) return e[n];
}, yO = /*#__PURE__*/ R(2, (e, t) => {
	if (hO(t)) return e.backing.delete(t), e;
	let n = V_(t), r = e.buckets.get(n);
	if (r === void 0) return e;
	for (let n = 0, i = r.length; n < i; n++) {
		let i = r[n];
		if (i === t || sv(t, i)) {
			e.backing.delete(i), r.splice(n, 1);
			break;
		}
	}
	return r.length === 0 && e.buckets.delete(n), e;
}), bO = sy, xO = zT, SO = RT, CO = GC, z = PC, wO = VC, TO = BC, EO = RC, DO = LC, OO = WC, kO = JC, AO = YC, jO = XC, MO = IC, NO = FC, PO = HC, FO = UC, IO = zy, LO = vw, RO = xw, zO = hw, BO = gw, VO = eT, HO = Sw, UO = rw, WO = _w, GO = Uw, KO = Xw, qO = Vw, JO = Zw, YO = Fw, XO = Lw, ZO = Rw, QO = zw, $O = vT, ek = bT, tk = ET, nk = wT, rk = kT, ik = OT, ak = AT, ok = Hw, sk = YT, ck = qT, lk = XT, uk = QT, dk = nE, fk = tE, pk = eE, mk = QC, hk = Cw, gk = ww, _k = bw, vk = Tw, yk = ew, bk = "~effect/BigDecimal", xk = {
	[bk]: bk,
	[B_]() {
		let e = kk(this);
		return W_(Y_(String(e.value)), J_(e.scale));
	},
	[ov](e) {
		return Sk(e) && Fk(this, e) === 0;
	},
	toString() {
		return `BigDecimal(${Lk(this)})`;
	},
	toJSON() {
		return {
			_id: "BigDecimal",
			value: String(this.value),
			scale: this.scale
		};
	},
	[Bv]() {
		return this.toJSON();
	},
	pipe() {
		return n_(this, arguments);
	}
}, Sk = (e) => R_(e, bk), Ck = (e, t) => {
	if (!Number.isSafeInteger(t)) throw RangeError(`Scale must be a safe integer, got ${t}`);
	let n = Object.create(xk);
	return n.value = e, n.scale = t, n;
}, wk = (e, t) => {
	let n = Ck(e, t);
	return n.normalized = n, n;
}, Tk = /*#__PURE__*/ BigInt(0), Ek = /*#__PURE__*/ BigInt(1), Dk = /*#__PURE__*/ BigInt(10), Ok = /*#__PURE__*/ wk(Tk, 0), kk = (e) => {
	if (e.normalized === void 0) {
		if (e.value === Tk) e.normalized = Ok;
		else {
			let t = `${e.value}`, n = Ak(t);
			e.normalized = wk(BigInt(t.slice(0, t.length - n)), e.scale - n);
		}
	}
	return e.normalized;
}, Ak = (e) => {
	let t = e.length;
	for (; e[t - 1] === "0";) t--;
	return e.length - t;
}, jk = 100, Mk = [Ek], Nk = (e, t) => e === t ? 0 : e < t ? -1 : 1, Pk = (e, t) => {
	let n = `${e.value < Tk ? -e.value : e.value}`, r = `${t.value < Tk ? -t.value : t.value}`, i = BigInt(n.length - r.length) - BigInt(e.scale) + BigInt(t.scale);
	if (i !== Tk) return i < Tk ? -1 : 1;
	let a = Math.max(n.length, r.length);
	return xb(n.padEnd(a, "0"), r.padEnd(a, "0"));
}, Fk = (e, t) => {
	if (e.scale === t.scale) return Nk(e.value, t.value);
	let n = Ik(e), r = Ik(t);
	if (n !== r) return n < r ? -1 : 1;
	if (n === 0) return 0;
	let i = e.scale - t.scale, a = Math.abs(i);
	if (a > jk) return n === -1 ? Pk(t, e) : Pk(e, t);
	let o = Mk[a] ??= Dk ** BigInt(a);
	return i > 0 ? Nk(e.value, t.value * o) : Nk(e.value * o, t.value);
}, Ik = (e) => e.value === Tk ? 0 : e.value < Tk ? -1 : 1, Lk = (e) => {
	let t = kk(e);
	if (Math.abs(t.scale) >= 16) return Rk(t);
	let n = t.value < Tk, r = `${n ? -t.value : t.value}`, i = t.scale > 0 ? r.padStart(t.scale + 1, "0") : r.padEnd(r.length - t.scale, "0"), a = i.length - t.scale, o = t.scale > 0 ? `${i.slice(0, a)}.${i.slice(a)}` : i;
	return n ? `-${o}` : o;
}, Rk = (e) => {
	if (zk(e)) return "0e+0";
	let t = kk(e), n = `${t.value}`, r = t.value < Tk ? 2 : 1, i = n.slice(0, r), a = n.slice(r), o = a.length - t.scale;
	return `${i}${a === "" ? "" : `.${a}`}e${o >= 0 ? "+" : ""}${o}`;
}, zk = (e) => e.value === Tk, Bk = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/", Vk = /*#__PURE__*/ (/* @__PURE__ */ new Uint8Array(123)).fill(255);
for (let e = 0; e < 64; e++) Vk[/*#__PURE__*/ Bk.charCodeAt(e)] = e;
Vk[61] = 0;
var Hk = RD, Uk = zD, Wk = HD, Gk = qD, Kk = JD, qk = nO;
({ ...Uv }), { ...Uv }, { ...ay }, Uv.toString, Uv[Bv], { ...ay };
// ../../node_modules/.pnpm/effect@4.1.5_patch_hash=14a7acd734809d8dddbf2c19c4ec01fdd2ffae60a612de42b5ed29860216052a/node_modules/effect/dist/internal/schema/annotations.js
function Jk(e) {
	return e.checks ? e.checks[e.checks.length - 1].annotations : e.annotations;
}
var Yk = "~structural", Xk = "~sentinels", Zk = "~constructor", Qk = /*#__PURE__*/ p_((e) => {
	let t = Jk(e)?.identifier;
	return typeof t == "string" ? t : e.getExpected(Qk);
}), $k = /*#__PURE__*/ Symbol.for("effect/schema/parser/missing"), eA = jE, tA = /*#__PURE__*/ eA($k), nA = /*#__PURE__*/ Object.assign(/*#__PURE__*/ eA($k), { [$k]: !0 }), rA = (e) => e[$k] === !0, iA = (e) => e === $k ? Ob() : kb(e), aA = (e) => e._tag === "None" ? tA : eA(e.value), oA = "~effect/SchemaIssue/Issue";
function sA(e) {
	return R_(e, oA) && e[oA] === oA;
}
function cA(e) {
	return Object.hasOwn(e, "input");
}
var lA = class {
	[oA] = oA;
	constructor(e, t) {
		t?.reportInput === !0 && e !== $k && (this.input = e);
	}
}, uA = class extends lA {
	_tag = "Filter";
	filter;
	issue;
	constructor(e, t, n, r) {
		super(n, r), this.filter = e, this.issue = t;
	}
}, dA = class extends lA {
	_tag = "Encoding";
	ast;
	issue;
	constructor(e, t, n, r) {
		super(n, r), this.ast = e, this.issue = t;
	}
}, fA = class extends lA {
	_tag = "Pointer";
	path;
	issue;
	constructor(e, t) {
		super(), this.path = e, this.issue = t;
	}
}, pA = class extends lA {
	_tag = "MissingKey";
	annotations;
	constructor(e) {
		super(), this.annotations = e;
	}
}, mA = class extends lA {
	_tag = "UnexpectedKey";
	ast;
	constructor(e, t, n) {
		super(t, n), this.ast = e;
	}
}, hA = class extends lA {
	_tag = "Composite";
	ast;
	issues;
	constructor(e, t, n, r) {
		super(n, r), this.ast = e, this.issues = t;
	}
}, gA = class extends lA {
	_tag = "InvalidType";
	ast;
	constructor(e, t, n) {
		super(t, n), this.ast = e;
	}
}, _A = class extends lA {
	_tag = "InvalidValue";
	annotations;
	constructor(e, t, n) {
		super(t, n), this.annotations = e;
	}
};
function vA(e, t, n, r, i) {
	return new hA(e, [new fA([t], n)], r, i);
}
var yA = class extends lA {
	_tag = "Forbidden";
	annotations;
	constructor(e, t, n) {
		super(t, n), this.annotations = e;
	}
}, bA = class extends lA {
	_tag = "AnyOf";
	ast;
	issues;
	constructor(e, t, n, r) {
		super(n, r), this.ast = e, this.issues = t;
	}
}, xA = class extends lA {
	_tag = "OneOf";
	ast;
	successes;
	constructor(e, t, n, r) {
		super(n, r), this.ast = e, this.successes = t;
	}
};
function SA(e, t, n) {
	if (sA(e)) return e;
	if (typeof e == "string") return new _A({ message: e }, t, n);
	let r = typeof e.issue == "string" ? new _A({ message: e.issue }, t, n) : e.issue;
	return new fA(e.path, r);
}
function CA(e, t, n) {
	if (e !== void 0) return typeof e == "boolean" ? e ? void 0 : new _A(void 0, t, n) : SA(e, t, n);
}
function wA(e, t, n, r) {
	return Array.isArray(t) ? bS(t) ? t.length === 1 ? SA(t[0], n, r) : new hA(e, wS(t, (e) => SA(e, n, r)), n, r) : void 0 : CA(t, n, r);
}
var TA = (e) => {
	let t = FA(e);
	if (t !== void 0) return t;
	switch (e._tag) {
		case "InvalidType": return kA(Qk(e.ast), e);
		case "InvalidValue": {
			let t = OA(e);
			if (t !== void 0) return kA(t, e);
			let n = DA(e);
			return n === void 0 ? "Expected a valid value" : `Invalid data ${n}`;
		}
		case "MissingKey": return "Missing key";
		case "UnexpectedKey": {
			let t = DA(e);
			return t === void 0 ? "Expected no excess property" : `Unexpected key with value ${t}`;
		}
		case "Forbidden": return "Forbidden operation";
		case "OneOf": {
			let t = DA(e);
			return t === void 0 ? "Expected exactly one member to match" : `Expected exactly one member to match the input ${t}`;
		}
	}
}, EA = (e) => FA(e) ?? FA(e.issue);
function DA(e) {
	return cA(e) ? kv(e.input) : void 0;
}
function OA(e) {
	let t = e.annotations?.expected;
	return typeof t == "string" ? t : void 0;
}
function kA(e, t) {
	let n = DA(t);
	return n === void 0 ? `Expected ${e}` : `Expected ${e}, got ${n}`;
}
function AA(e, t) {
	let n = t(e);
	if (n !== void 0 || e.issue._tag !== "InvalidValue") return n;
	let r = OA(e.issue);
	return r === void 0 ? kA(jA(e.filter), e) : kA(r, e.issue);
}
function jA(e) {
	let t = e.annotations?.expected;
	if (typeof t == "string") return t;
	switch (e._tag) {
		case "Filter": return "<filter>";
		case "FilterGroup": return e.checks.map((e) => jA(e)).join(" & ");
	}
}
function MA() {
	return (e) => PA(e, "");
}
var NA = /*#__PURE__*/ MA();
function PA(e, t, n) {
	let r;
	switch (e._tag) {
		case "Filter": return PA(e.issue, t, n ?? AA(e, EA));
		case "Encoding": return PA(e.issue, t, n);
		case "Pointer": return PA(e.issue, t + Mv(e.path), n);
		case "Composite":
		case "AnyOf":
			if (e._tag === "Composite" || e.issues.length > 0) return e.issues.map((e) => PA(e, t, n)).join("\n");
			r = n ?? FA(e) ?? kA(Qk(e.ast), e);
			break;
		default: r = n ?? TA(e);
	}
	return t ? `${r}\n  at ${t}` : r;
}
function FA(e) {
	if (e._tag === "Pointer" || e._tag === "Composite") return;
	if (e._tag === "Encoding") return FA(e.issue);
	let t = (e._tag === "Filter" ? e.filter.annotations : "annotations" in e ? e.annotations : e.ast.annotations)?.[e._tag === "MissingKey" ? "messageMissingKey" : e._tag === "UnexpectedKey" ? "messageUnexpectedKey" : "message"];
	if (typeof t == "string") return t;
}
// ../../node_modules/.pnpm/effect@4.1.5_patch_hash=14a7acd734809d8dddbf2c19c4ec01fdd2ffae60a612de42b5ed29860216052a/node_modules/effect/dist/internal/schema/cause.js
function IA(e) {
	let t;
	for (let n of e.reasons) {
		if (!_D(n) || !sA(n.error)) return;
		t ??= n.error;
	}
	return t;
}
function LA(e, t) {
	let n = IA(e);
	if (n === void 0) throw Error(t, { cause: e });
	return n;
}
// ../../node_modules/.pnpm/effect@4.1.5_patch_hash=14a7acd734809d8dddbf2c19c4ec01fdd2ffae60a612de42b5ed29860216052a/node_modules/effect/dist/SchemaGetter.js
var RA = (e) => Object.assign(Object.create(r_), e);
function zA(e) {
	return qA(() => kb(e));
}
function BA(e) {
	return JA((t, n) => MO(e(t, n)));
}
function VA(e) {
	return BA((t, n) => {
		let r = { message: e(t) };
		return Mb(t) ? new yA(r, t.value, n) : new yA(r);
	});
}
var HA = /*#__PURE__*/ VA(() => "Encoding is not supported"), UA = /*#__PURE__*/ RA({ _tag: "Passthrough" });
function WA() {
	return UA;
}
function GA(e) {
	return RA({
		_tag: "Transform",
		transform: e
	});
}
function KA(e) {
	return RA({
		_tag: "TransformEffect",
		transform: e
	});
}
function qA(e) {
	return RA({
		_tag: "TransformOptional",
		transform: e
	});
}
function JA(e) {
	return RA({
		_tag: "TransformOptionalEffect",
		transform: e
	});
}
function YA() {
	return qA(() => Ob());
}
function XA(e) {
	return JA((t) => {
		let n = Vb(t, N_);
		return Mb(n) ? z(n) : hk(e, kb);
	});
}
function ZA() {
	return GA(globalThis.String);
}
function QA() {
	return GA(globalThis.Number);
}
function $A() {
	return KA((e, t) => {
		try {
			return z(globalThis.BigInt(e));
		} catch {
			return MO(new _A({ expected: "a value that can be converted to a bigint" }, e, t));
		}
	});
}
// ../../node_modules/.pnpm/effect@4.1.5_patch_hash=14a7acd734809d8dddbf2c19c4ec01fdd2ffae60a612de42b5ed29860216052a/node_modules/effect/dist/SchemaTransformation.js
var ej = class extends i_ {
	_tag = "Middleware";
	decode;
	encode;
	constructor(e, t) {
		super(), this.decode = e, this.encode = t;
	}
	flip() {
		return new ej(this.encode, this.decode);
	}
}, tj = "~effect/SchemaTransformation/Transformation", nj = class extends i_ {
	[tj] = tj;
	_tag = "Transformation";
	decode;
	encode;
	constructor(e, t) {
		super(), this.decode = e, this.encode = t;
	}
	flip() {
		return new nj(this.encode, this.decode);
	}
};
function rj(e) {
	return R_(e, tj) && e[tj] === tj;
}
var ij = (e) => rj(e) ? e : new nj(e.decode, e.encode);
function aj(e) {
	return new nj(KA(e.decode), KA(e.encode));
}
function oj(e) {
	return new nj(GA(e.decode), GA(e.encode));
}
function sj(e) {
	return new nj(qA(e.decode), qA(e.encode));
}
var cj = /*#__PURE__*/ new nj(/*#__PURE__*/ WA(), /*#__PURE__*/ WA());
function lj() {
	return cj;
}
var uj = /*#__PURE__*/ new nj(/*#__PURE__*/ QA(), /*#__PURE__*/ GA((e) => Object.is(e, -0) ? "-0" : globalThis.String(e))), dj = /*#__PURE__*/ new nj(/*#__PURE__*/ $A(), /*#__PURE__*/ ZA()), fj = (e) => I_(e) && typeof e.message == "string", pj = (e) => {
	let t = Object.hasOwn(e, "cause") ? Error(e.message, { cause: _j(e.cause) }) : Error(e.message);
	return typeof e.name == "string" && e.name !== "Error" && (t.name = e.name), typeof e.stack == "string" && (t.stack = e.stack), t;
}, mj = (e) => {
	try {
		let t = Iv(e);
		return t === void 0 ? kv(e) : JSON.parse(t);
	} catch {
		return kv(e);
	}
}, hj = (e, t, n) => {
	let r = {
		name: e.name,
		message: typeof e.message == "string" ? e.message : ""
	};
	return t?.includeStack && typeof e.stack == "string" && (r.stack = e.stack), !t?.excludeCause && e.cause !== void 0 && (r.cause = n(e.cause)), r;
}, gj = (e) => {
	let t = /* @__PURE__ */ new WeakSet(), n = (r) => {
		if (z_(r)) {
			if (t.has(r)) return "[Circular]";
			t.add(r);
			let i = hj(r, e, n);
			return t.delete(r), i;
		}
		return mj(r);
	};
	return n;
}, _j = (e) => fj(e) ? pj(e) : e, vj = (e) => oj({
	decode: _j,
	encode: gj(e)
});
// ../../node_modules/.pnpm/effect@4.1.5_patch_hash=14a7acd734809d8dddbf2c19c4ec01fdd2ffae60a612de42b5ed29860216052a/node_modules/effect/dist/SchemaAST.js
function yj(e) {
	return (t) => t._tag === e;
}
var bj = /*#__PURE__*/ yj("Declaration"), xj = /*#__PURE__*/ yj("Never"), Sj = /*#__PURE__*/ yj("Literal"), Cj = /*#__PURE__*/ yj("UniqueSymbol"), wj = /*#__PURE__*/ yj("Arrays"), Tj = /*#__PURE__*/ yj("Objects"), Ej = /*#__PURE__*/ yj("Suspend"), Dj = class {
	to;
	transformation;
	constructor(e, t) {
		this.to = e, this.transformation = t;
	}
}, Oj = {}, kj = class {
	isOptional;
	isMutable;
	constructorDefault;
	annotations;
	constructor(e, t, n = void 0, r = void 0) {
		this.isOptional = e, this.isMutable = t, this.constructorDefault = n, this.annotations = r;
	}
}, Aj = "~effect/Schema", jj = class {
	[Aj] = Aj;
	annotations;
	checks;
	encoding;
	context;
	constructor(e = void 0, t = void 0, n = void 0, r = void 0) {
		this.annotations = e, this.checks = t, this.encoding = n, this.context = r;
	}
	toString() {
		return `<${this._tag}>`;
	}
}, Mj = class extends jj {
	_tag = "Declaration";
	typeParameters;
	run;
	encodingChecks;
	encodingRun;
	constructor(e, t, n, r, i, a, o, s) {
		super(n, r, i, a), this.typeParameters = e, this.run = t, this.encodingChecks = o, this.encodingRun = s;
	}
	getParser() {
		let e;
		return (t, n) => {
			if (t === $k) return tA;
			e ??= this.run(this.typeParameters);
			try {
				return e(t, this, n);
			} catch (e) {
				return FO(e);
			}
		};
	}
	_rebuild(e, t, n, r, i) {
		let a = cN(this.typeParameters, e);
		return a === this.typeParameters && t === this.checks && n === this.encodingChecks && r === this.run && i === this.encodingRun ? this : new Mj(a, r, this.annotations, t, void 0, this.context, n, i);
	}
	recur(e) {
		return this._rebuild(e, this.checks, this.encodingChecks, this.run, this.encodingRun);
	}
	flip(e) {
		return this._rebuild(e, this.encodingChecks, this.checks, this.encodingRun ?? this.run, this.run);
	}
	getExpected() {
		let e = this.annotations?.expected;
		return typeof e == "string" ? e : "<Declaration>";
	}
}, Nj = /*#__PURE__*/ new class extends jj {
	_tag = "Null";
	getParser() {
		return TN(this, null);
	}
	getExpected() {
		return "null";
	}
}(), Pj = class extends jj {
	_tag = "Undefined";
	getParser() {
		return TN(this, void 0);
	}
	toCodecJson() {
		return XM(this, [Fj]);
	}
	getExpected() {
		return "undefined";
	}
}, Fj = /*#__PURE__*/ new Dj(Nj, /*#__PURE__*/ new nj(/*#__PURE__*/ GA(() => void 0), /*#__PURE__*/ GA(() => null))), Ij = /*#__PURE__*/ new Pj(), Lj = /*#__PURE__*/ new class extends jj {
	_tag = "Unknown";
	getParser() {
		return EN(this, F_);
	}
	getExpected() {
		return "unknown";
	}
}();
function Rj(e) {
	return typeof e == "number" ? `parts[${e}]` : e;
}
function zj(e, t, n) {
	if (n.has(e)) return !0;
	if (e.encoding) throw Error(`TemplateLiteral parts cannot have an encoding at ${Rj(t)}`);
	let r;
	switch (e._tag) {
		case "String":
		case "Number":
		case "BigInt":
			r = !0;
			break;
		case "Literal":
		case "Enum":
			r = !e.checks;
			break;
		case "TemplateLiteral": {
			let i = Rj(t);
			r = !e.checks && e.parts.every((e, t) => zj(e, `${i}.parts[${t}]`, n));
			break;
		}
		case "Union": {
			let i = Rj(t);
			r = !e.checks && e.types.every((e, t) => zj(e, `${i}.types[${t}]`, n));
			break;
		}
		default: return !1;
	}
	return r && n.add(e), r;
}
var Bj = class extends jj {
	_tag = "TemplateLiteral";
	parts;
	encodedParts;
	literals;
	suffixLengths;
	constructor(e, t, n, r, i) {
		super(t, n, r, i);
		let a = [], o = [], s = /* @__PURE__ */ new Set();
		for (let t = 0; t < e.length; t++) {
			let n = e[t];
			if (!zj(n, t, s)) throw Error(`Invalid TemplateLiteral part ${n._tag}`);
			a.push(n), o.push(n._tag === "Literal" ? globalThis.String(n.literal) : void 0);
		}
		let c = Array(a.length + 1);
		c[a.length] = 0;
		for (let e = a.length - 1; e >= 0; e--) c[e] = c[e + 1] + (o[e]?.length ?? 0);
		this.parts = e, this.encodedParts = a, this.literals = o, this.suffixLengths = c;
	}
	getParser(e) {
		let t = e(mN(Wj, new Xj(!1, this.parts.map(AN), []), Vj(this)));
		return (e, n) => {
			if (e === $k) return tA;
			let r = t(e, n);
			return r._tag === "Success" ? nA : gk(r, {
				onSuccess: () => e,
				onFailure: (t) => new hA(this, [t], e, n)
			});
		};
	}
	getExpected() {
		return "string";
	}
	matchPart(e, t) {
		return DN(this, e, t) === void 0 ? void 0 : e;
	}
};
function Vj(e) {
	return new nj(KA((t, n) => {
		let r = DN(e, t, n);
		return r ? z(r) : MO(new _A({ expected: "a string matching template literal parts" }, t, n));
	}), GA((e) => e.join("")));
}
var Hj = class extends jj {
	_tag = "Literal";
	literal;
	constructor(e, t, n, r, i) {
		if (super(t, n, r, i), typeof e == "number" && !globalThis.Number.isFinite(e)) throw Error(`A numeric literal must be finite, got ${kv(e)}`);
		this.literal = e;
	}
	getParser() {
		return TN(this, this.literal);
	}
	matchPart(e, t) {
		return e === globalThis.String(this.literal) ? this.literal : void 0;
	}
	toCodecJson() {
		return typeof this.literal == "bigint" ? Uj(this) : this;
	}
	toCodecStringTree() {
		return typeof this.literal == "string" ? this : Uj(this);
	}
	getExpected() {
		return typeof this.literal == "string" ? JSON.stringify(this.literal) : globalThis.String(this.literal);
	}
};
function Uj(e) {
	let t = globalThis.String(e.literal);
	return XM(e, [new Dj(new Hj(t), new nj(GA(() => e.literal), GA(() => t)))]);
}
var Wj = /*#__PURE__*/ new class extends jj {
	_tag = "String";
	getParser() {
		return EN(this, E_);
	}
	matchPart(e, t) {
		let n = this.checks;
		return n && !t.disableChecks && BN(n, e, void 0, this, t) ? void 0 : e;
	}
	getExpected() {
		return "string";
	}
}(), Gj = class extends jj {
	_tag = "Number";
	getParser() {
		return EN(this, D_);
	}
	matchKey(e, t) {
		return this._match(MN, e, t);
	}
	matchPart(e, t) {
		return this._match(jN, e, t);
	}
	_match(e, t, n) {
		if (!e.test(t)) return;
		let r = globalThis.Number(t);
		return n.disableChecks || !this.checks ? r : BN(this.checks, r, void 0, this, n) ? void 0 : r;
	}
	toCodecJson() {
		return this.checks && (Kj(this.checks, "effect/schema/isFinite") || Kj(this.checks, "effect/schema/isInt")) ? this : XM(this, [GM]);
	}
	toCodecStringTree() {
		return this.toCodecJson() === this ? XM(this, [FN]) : XM(this, [IN]);
	}
	getExpected() {
		return "number";
	}
};
function Kj(e, t) {
	return e.some((e) => e.annotations?.representation?.id === t || e._tag === "FilterGroup" && Kj(e.checks, t));
}
var qj = /*#__PURE__*/ new Gj(), Jj = /*#__PURE__*/ new class extends jj {
	_tag = "Boolean";
	getParser() {
		return EN(this, O_);
	}
	getExpected() {
		return "boolean";
	}
}(), Yj = /*#__PURE__*/ new class extends jj {
	_tag = "BigInt";
	getParser() {
		return EN(this, k_);
	}
	matchPart(e, t) {
		if (!LN.test(e)) return;
		let n = globalThis.BigInt(e);
		return t.disableChecks || !this.checks ? n : BN(this.checks, n, void 0, this, t) ? void 0 : n;
	}
	toCodecStringTree() {
		return XM(this, [zN]);
	}
	getExpected() {
		return "bigint";
	}
}(), Xj = class extends jj {
	_tag = "Arrays";
	isMutable;
	elements;
	rest;
	encodingChecks;
	constructor(e, t, n, r, i, a, o, s) {
		super(r, i, a, o), this.isMutable = e, this.elements = t, this.rest = n, this.encodingChecks = s;
		let c = !1;
		for (let e = 0; e < t.length; e++) if (_N(t[e])) c = !0;
		else if (c) throw Error("A required element cannot follow an optional element. ts(1257)");
		if (c && n.length > 1) throw Error("A required element cannot follow an optional element. ts(1257)");
		for (let e = 1; e < n.length; e++) if (_N(n[e])) throw Error("An optional element cannot follow a rest element. ts(1266)");
	}
	getParser(e, t = e) {
		let n = this, r, i, a = n.elements.length, o = Math.max(0, n.rest.length - 1);
		function s(e, t) {
			return t < a ? r[t] : t >= e ? i[t - e + 1] : i[0];
		}
		let c = (e) => {
			let { input: t, len: r, options: i } = e;
			if (n.rest.length === 0 && r > a) for (let o = a; o < r; o++) {
				let r = new mA(n, t[o], i), a = new fA([o], r);
				if (i.errors === "all") e.issues ? e.issues.push(a) : e.issues = [a];
				else return MO(new hA(n, [a], t, i));
			}
			return e.issues ? MO(new hA(n, e.issues, t, i)) : eA(e.output);
		}, l = (e, t) => {
			let r = e.length, i = {
				ast: n,
				getParser: s,
				input: e,
				len: r,
				tailThreshold: Math.max(a, r - o),
				output: [],
				issues: void 0,
				options: t
			}, u = n.rest.length === 0 ? a : Math.max(r, a + o), d = t.concurrency === void 0 ? 1 : VT(t.concurrency), f = d === 1 ? $j(i, e, 0, u) : eM(i, e, {
				concurrency: d,
				end: u
			});
			if (!f) return c(i);
			if (yw(f)) return _k(f, () => c(i));
			let p = !0;
			return EO(() => p ? (p = !1, LO(f, () => c(i))) : l(e, t));
		};
		return (e, a) => {
			if (e === $k) return tA;
			try {
				return Array.isArray(e) ? (r || (r = n.elements.map((e) => ({
					ast: e,
					parser: t(e)
				})), i = n.rest.map((e) => ({
					ast: e,
					parser: t(e)
				}))), l(e, a)) : MO(new gA(n, e, a));
			} catch (e) {
				return FO(e);
			}
		};
	}
	_rebuild(e, t, n) {
		let r = cN(this.elements, e), i = cN(this.rest, e);
		return r === this.elements && i === this.rest && t === this.checks && n === this.encodingChecks ? this : new Xj(this.isMutable, r, i, this.annotations, t, void 0, this.context, n);
	}
	recur(e) {
		return this._rebuild(e, this.checks, this.encodingChecks);
	}
	flip(e) {
		return this._rebuild(e, this.encodingChecks, this.checks);
	}
	getExpected() {
		return "array";
	}
};
function Zj(e, t, n, r) {
	if (n._tag === "Failure") return tM(e, e.ast, r, n);
	let i = rA(n) ? t : n[$v];
	if (i !== $k) e.output[r] = i;
	else {
		let t = e.getParser(e.tailThreshold, r);
		if (_N(t.ast)) return;
		let n = new fA([r], new pA(t.ast.context?.annotations));
		if (e.options.errors === "all") e.issues ? e.issues.push(n) : e.issues = [n];
		else return NE(new hA(e.ast, [n], e.input, e.options));
	}
}
var Qj = {
	onItem(e, t, n) {
		let r = n < e.len ? t : $k;
		return e.getParser(e.tailThreshold, n).parser(r, e.options);
	},
	step: Zj
}, $j = /*#__PURE__*/ HT()(Qj), eM = /*#__PURE__*/ WT()(Qj), tM = (e, t, n, r) => {
	if (r.cause.reasons.length === 0) return r;
	let i = IA(r.cause);
	if (i === void 0) return ME(CD(r.cause, (r) => new hA(t, [new fA([n], r)], e.input, e.options)));
	let a = new fA([n], i);
	if (e.options.errors === "all") e.issues ? e.issues.push(a) : e.issues = [a];
	else return NE(new hA(t, [a], e.input, e.options));
}, nM = "[+-]?(?:\\d+(?:\\.\\d+)?|\\.\\d+)(?:[Ee][+-]?\\d+)?";
function rM(e, t, n = Oj) {
	let r, i;
	function a(t) {
		switch (t._tag) {
			case "String":
			case "TemplateLiteral": return (r ??= Object.keys(e)).filter((e) => t.matchPart(e, n) !== void 0);
			case "Number": return (r ??= Object.keys(e)).filter((e) => t.matchKey(e, n) !== void 0);
			case "Symbol": return (i ??= Object.getOwnPropertySymbols(e)).filter((r) => Object.prototype.propertyIsEnumerable.call(e, r) && t.matchKey(r, n) !== void 0);
			case "Union": return [...new Set(t.types.flatMap(a))];
			default: return [];
		}
	}
	return a(ON(SN(t)));
}
var iM = class {
	name;
	type;
	constructor(e, t) {
		this.name = e, this.type = t;
	}
};
function aM(e) {
	switch (e._tag) {
		case "String":
		case "Number":
		case "Symbol":
		case "TemplateLiteral": return !0;
		case "Union": return e.types.every(aM);
		default: return !1;
	}
}
function oM(e) {
	let t = QM(e);
	switch (t._tag) {
		case "String":
		case "Number":
		case "Symbol":
		case "TemplateLiteral": return !0;
		case "Union": return t.types.every(oM);
		default: return !1;
	}
}
function sM(e) {
	return aM(e) && oM(e);
}
var cM = class {
	parameter;
	type;
	constructor(e, t) {
		if (!sM(e)) throw Error(`Invalid index signature parameter ${e._tag}`);
		if (this.parameter = e, this.type = t, _N(t) || t.encoding !== void 0 && _N(SN(t))) throw Error("Cannot use `Schema.optionalKey` or `Schema.optional` with index signatures. Index signatures already allow keys to be absent; use `Schema.UndefinedOr` to allow `undefined` values.");
	}
}, lM = class extends jj {
	_tag = "Objects";
	propertySignatures;
	indexSignatures;
	encodingChecks;
	constructor(e, t, n, r, i, a, o) {
		super(n, r, i, a), this.propertySignatures = e, this.indexSignatures = t, this.encodingChecks = o;
	}
	getParser(e, t = e) {
		let n = this, r = n.propertySignatures.length, i = n.indexSignatures.length;
		if (!r && !i) return EN(n, P_);
		let a, o, s = () => (a || (a = n.propertySignatures.map((e) => ({
			parser: t(e.type),
			name: e.name,
			type: e.type,
			ownOnly: DM(e.name)
		})), o = i ? n.indexSignatures.map((n) => ({
			is: n,
			parserKey: e(ON(n.parameter)),
			parserValue: t(n.type)
		})) : void 0), a), c = () => {
			let e = new Set(n.propertySignatures.map((e) => typeof e.name == "number" ? globalThis.String(e.name) : e.name)), t = (t, i, a, o, s) => {
				if (s._tag === "Failure") return tM(t, n, i, s) ?? PE;
				let c = rA(s) ? o : s[$v];
				if (a !== $k && c !== $k) {
					if (r && (e.has(i) || e.has(typeof a == "number" ? globalThis.String(a) : a))) return PE;
					w_(t.out, a, c);
				}
				return PE;
			}, c = (e, r, i, a) => {
				if (!a) {
					let t = i.parserKey(r, e.options);
					if (!yw(t)) return LO(VO(t), (t) => c(e, r, i, t));
					a = t;
				}
				if (a._tag === "Failure") return tM(e, n, r, a) ?? PE;
				let o = rA(a) ? r : a[$v], s = e.input[r], l = i.parserValue(s, e.options);
				return yw(l) ? t(e, r, o, s, l) : LO(VO(l), (n) => t(e, r, o, s, n));
			}, l = (e, n, r) => {
				let i = e.input[n], a = r.parserValue(i, e.options);
				return yw(a) ? t(e, n, n, i, a) : LO(VO(a), (r) => t(e, n, n, i, r));
			}, u = i ? WT()({
				onItem: (e, [t, n]) => n.is.parameter === Wj ? l(e, t, n) : c(e, t, n),
				step: (e, t, n) => n._tag === "Failure" ? n : void 0
			}) : void 0;
			return yk(function* (t, d) {
				if (t === $k) return $k;
				if (typeof t != "object" || !t || Array.isArray(t)) return yield* MO(new gA(n, t, d));
				s();
				let f = t, p = {}, m = {
					ast: n,
					input: f,
					out: p,
					issues: void 0,
					options: d
				}, h = d.errors === "all", g = d.onExcessProperty === "error", _ = d.concurrency === void 0 ? 1 : VT(d.concurrency), v = i && g ? n.indexSignatures.map((e) => rM(f, e.parameter, d)) : void 0;
				if (g) {
					let r = v ? new Set(e) : e;
					if (v) for (let e of v) for (let t of e) r.add(t);
					let i = C_(f);
					for (let e = 0; e < i.length; e++) {
						let a = i[e];
						if (!r.has(a)) {
							let e = new mA(n, f[a], d), r = new fA([a], e);
							if (h) {
								m.issues ? m.issues.push(r) : m.issues = [r];
								continue;
							}
							return yield* MO(new hA(n, [r], t, d));
						}
					}
				}
				if (r) {
					let e = _ === 1 ? fM(m, a) : pM(m, a, { concurrency: _ });
					e && (yield* e);
				}
				if (i && _ === 1) for (let e = 0; e < i; e++) {
					let t = o[e], n = t.is.parameter === Wj ? l : c, r = v?.[e] ?? (t.is.parameter === Wj ? Object.keys(f) : rM(f, t.is.parameter, d));
					for (let e = 0; e < r.length; e++) {
						let i = n(m, r[e], t);
						if (!yw(i)) yield* i;
						else if (i._tag === "Failure") return yield* i;
					}
				}
				else if (u) {
					let e = SS();
					for (let t = 0; t < i; t++) {
						let n = o[t], r = v?.[t] ?? (n.is.parameter === Wj ? Object.keys(f) : rM(f, n.is.parameter, d));
						for (let t = 0; t < r.length; t++) e.push([r[t], n]);
					}
					let t = u(m, e, { concurrency: _ });
					t && (yield* t);
				}
				return m.issues ? yield* MO(new hA(n, m.issues, t, d)) : p;
			});
		};
		if (i) return c();
		let l, u = (e, t, n) => {
			let r = a[t];
			return LO(VO(n), (n) => {
				let i = {
					...e,
					out: { ...e.out }
				}, o = uM(i, r, n);
				if (o) return o;
				let s = () => eA(i.out), c = fM(i, a.slice(t + 1));
				return c ? _k(c, s) : s();
			});
		};
		return (e, t) => {
			if (e === $k) return tA;
			if (t.errors === "all" || t.onExcessProperty !== void 0 || t.concurrency !== void 0 && VT(t.concurrency) !== 1) return (l ??= c())(e, t);
			if (typeof e != "object" || !e || Array.isArray(e)) return MO(new gA(n, e, t));
			let r = s(), i = e, a = {}, o = {
				ast: n,
				input: i,
				out: a,
				issues: void 0,
				options: t
			};
			try {
				for (let e = 0; e < r.length; e++) {
					let n = r[e], s = n.name, c = n.ownOnly ? Object.hasOwn(i, s) : s in i, l = c ? i[s] : $k, d = n.parser(l, t);
					if (!yw(d)) return u(o, e, d);
					if (rA(d)) {
						c && w_(a, s, l);
						continue;
					}
					let f = uM(o, n, d);
					if (f) return f;
				}
			} catch (e) {
				return FO(e);
			}
			return eA(a);
		};
	}
	_rebuild(e, t, n, r) {
		let i = cN(this.propertySignatures, (t) => {
			let n = e(t.type);
			return n === t.type ? t : new iM(t.name, n);
		}), a = cN(this.indexSignatures, (n) => {
			let r = t(n.parameter), i = e(n.type);
			return r === n.parameter && i === n.type ? n : new cM(r, i);
		});
		return i === this.propertySignatures && a === this.indexSignatures && n === this.checks && r === this.encodingChecks ? this : new lM(i, a, this.annotations, n, void 0, this.context, r);
	}
	flip(e) {
		return this._rebuild(e, e, this.encodingChecks, this.checks);
	}
	recur(e, t = e) {
		return this._rebuild(e, t, this.checks, this.encodingChecks);
	}
	getExpected() {
		return this.propertySignatures.length === 0 && this.indexSignatures.length === 0 ? "object | array" : "object";
	}
};
function uM(e, t, n) {
	if (n._tag === "Failure") return tM(e, e.ast, t.name, n);
	if (rA(n)) return;
	let r = n[$v];
	if (r !== $k) w_(e.out, t.name, r);
	else if (delete e.out[t.name], !_N(t.type)) {
		let n = new fA([t.name], new pA(t.type.context?.annotations));
		if (e.options.errors === "all") {
			e.issues ? e.issues.push(n) : e.issues = [n];
			return;
		}
		return NE(new hA(e.ast, [n], e.input, e.options));
	}
}
var dM = {
	onItem(e, t) {
		if (!(t.ownOnly ? Object.hasOwn(e.input, t.name) : t.name in e.input)) return t.parser($k, e.options);
		let n = e.input[t.name];
		return w_(e.out, t.name, n), t.parser(n, e.options);
	},
	step: uM
}, fM = /*#__PURE__*/ HT()(dM), pM = /*#__PURE__*/ WT()(dM);
function mM(e, t) {
	return e ? t ? [...e, ...t] : e : t;
}
function hM(e, t, n) {
	return new lM(C_(e).map((t) => new iM(t, e[t].ast)), [], n, t);
}
function gM(e) {
	return e.ast;
}
function _M(e, t, n) {
	return new AM(e.map(gM), t, void 0, n);
}
function vM(e, t) {
	if (e.encoding || t.some((e) => e.encoding)) throw Error("StructWithRest does not support encodings");
	let n = e.propertySignatures, r = e.indexSignatures, i = e.checks;
	for (let e of t) {
		for (let t of e.propertySignatures) if (n.some((e) => e.name === t.name)) throw Error(`Duplicate identifier: ${JSON.stringify(t.name)}. ts(2300)`);
		n = n.concat(e.propertySignatures), r = r.concat(e.indexSignatures), i = mM(i, e.checks);
	}
	return new lM(n, r, void 0, i);
}
function yM(e) {
	if (e.encoding) throw Error("mutable does not support encodings");
	return new Xj(!0, e.elements, e.rest, e.annotations, e.checks, void 0, e.context, e.encodingChecks);
}
var bM = /*#__PURE__*/ m_((e) => {
	for (;;) {
		if (Ej(e)) return Lj;
		let t = e.encoding;
		if (!t) return e.recur?.(bM, a_) ?? e;
		if (t.some((e) => e.transformation._tag === "Middleware" && e.transformation.decode !== a_)) return Lj;
		e = t[t.length - 1].to;
	}
});
function xM(e) {
	switch (e._tag) {
		case "Null": return ["null"];
		case "Undefined": return ["undefined"];
		case "String":
		case "TemplateLiteral": return ["string"];
		case "Number": return ["number"];
		case "Boolean": return ["boolean"];
		case "Symbol":
		case "UniqueSymbol": return ["symbol"];
		case "BigInt": return ["bigint"];
		case "Arrays": return ["array"];
		case "ObjectKeyword": return [
			"object",
			"array",
			"function"
		];
		case "Objects": return e.propertySignatures.length || e.indexSignatures.length ? ["object"] : [
			"string",
			"number",
			"boolean",
			"symbol",
			"bigint",
			"object",
			"array",
			"function"
		];
		case "Enum": return Array.from(new Set(e.enums.map(([, e]) => typeof e)));
		case "Literal": return [typeof e.literal];
		case "Union": return Array.from(new Set(e.types.flatMap(xM)));
		default: return [
			"null",
			"undefined",
			"string",
			"number",
			"boolean",
			"symbol",
			"bigint",
			"object",
			"array",
			"function"
		];
	}
}
function SM(e) {
	switch (e._tag) {
		default: return [];
		case "Declaration": {
			let t = e.annotations?.[Xk];
			return Array.isArray(t) ? t : [];
		}
		case "Objects": return e.propertySignatures.flatMap((e) => {
			let t = e.type;
			if (!_N(t)) {
				if (Sj(t)) return [{
					key: e.name,
					literal: t.literal
				}];
				if (Cj(t)) return [{
					key: e.name,
					literal: t.symbol
				}];
			}
			return [];
		});
		case "Arrays": return e.elements.flatMap((e, t) => {
			if (!_N(e)) {
				if (Sj(e)) return [{
					key: t,
					literal: e.literal
				}];
				if (Cj(e)) return [{
					key: t,
					literal: e.symbol
				}];
			}
			return [];
		});
		case "Union": {
			if (e.types.length === 0) return [];
			let t = e.types.map((e) => SM(bM(e)));
			return t[0].filter((e) => t.every((t) => t.some((t) => t.key === e.key && t.literal === e.literal)));
		}
		case "Suspend": return SM(e.thunk());
	}
}
var CM = /*#__PURE__*/ new WeakMap(), wM = /*#__PURE__*/ Object.freeze([]), TM = (e) => e === null ? "null" : Array.isArray(e) ? "array" : typeof e, EM = /*#__PURE__*/ new Set(Reflect.ownKeys(Object.prototype)).add("__proto__"), DM = (e) => EM.has(typeof e == "number" ? globalThis.String(e) : e), OM = (e, t) => Object.hasOwn(e, t) || t in e && !DM(t);
function kM(e) {
	let t = CM.get(e);
	if (t) return t;
	let n, r = 0, i, a, o = !0, s = [];
	for (let t = 0; t < e.length; t++) {
		let c = e[t], l = bM(c);
		if (xj(l)) continue;
		if (Sj(l) || Cj(l)) {
			a ??= /* @__PURE__ */ new Map();
			let e = Sj(l) ? l.literal : l.symbol;
			s[t] = e;
			let n = a.get(e);
			n || a.set(e, n = []), n.push(t);
		} else o = !1;
		let u = SM(l);
		if (u.length) {
			n ??= /* @__PURE__ */ new Map(), r++;
			for (let { key: e, literal: r } of u) {
				let i = n.get(e);
				i || n.set(e, i = [/* @__PURE__ */ new Map(), /* @__PURE__ */ new Set()]), i[1].add(t);
				let a = i[0].get(r);
				a || i[0].set(r, a = /* @__PURE__ */ new Set()), a.add(t);
			}
		} else {
			i ??= {};
			let e = xM(l);
			for (let n of e) (i[n] ??= []).push(t);
		}
	}
	let c = {}, l = (e) => c[e] ??= Object.freeze(i?.[e] ?? wM);
	if (o && a) a.forEach(Object.freeze), t = (e) => a.get(e) ?? wM;
	else if (n?.size === 1 && !i) {
		let [r, [i]] = n.entries().next().value, a = /* @__PURE__ */ new Map();
		for (let [e, t] of i) a.set(e, Object.freeze(Array.from(t)));
		let o = Object.freeze(e.map((e, t) => t));
		t = (e, t) => {
			if (L_(e)) {
				let n = OM(e, r) ? e[r] : void 0;
				if (n !== void 0) return a.get(n) ?? wM;
				if (t) return o;
			}
			return wM;
		};
	} else if (n) {
		let e;
		for (let t of n) (!e || t[1][0].size > e[1][0].size) && t[1][1].size === r && (e = t);
		t = (t, r) => {
			let a = TM(t);
			if (!L_(t)) return l(a);
			let o = new Set(i?.[a]), s;
			if (e) {
				let [n, [i]] = e, c = OM(t, n), u = c ? t[n] : void 0;
				if (c && (!r || u !== void 0)) {
					let e = i.get(u);
					if (!e) return l(a);
					for (let t of e) o.add(t);
					s = n;
				}
			}
			if (s === void 0) for (let [e, [i, a]] of n) {
				let n = OM(t, e), s = n ? t[e] : void 0;
				if (n && (!r || s !== void 0)) {
					let e = i.get(s);
					if (e) for (let t of e) o.add(t);
				} else if (r) for (let e of a) o.add(e);
			}
			for (let [e, [i, a]] of n) {
				if (e === s) continue;
				let n = OM(t, e), c = n ? t[e] : void 0;
				if (n && (!r || c !== void 0)) {
					let e = i.get(c);
					for (let t of o) a.has(t) && !e?.has(t) && o.delete(t);
				}
			}
			return Array.from(o).sort((e, t) => e - t);
		};
	} else t = (e) => {
		let t = l(TM(e));
		return a ? t.filter((t) => s[t] === void 0 || s[t] === e) : t;
	};
	return CM.set(e, t), t;
}
var AM = class extends jj {
	_tag = "Union";
	types;
	options;
	encodingChecks;
	constructor(e, t, n, r, i, a, o) {
		super(n, r, i, a), this.types = e, this.options = t, this.encodingChecks = o;
	}
	getParser(e, t) {
		let n = this, r = t !== void 0, i = [], a = (t) => i[t] ??= e(n.types[t]), o;
		return (e, t) => {
			if (e === $k) return tA;
			let i = (o ??= kM(n.types))(e, r);
			if (i.length === 0) return MO(new bA(n, [], e, t));
			if (i.length === 1) {
				let r = a(i[0])(e, t);
				return r._tag === "Success" ? r : yw(r) ? jM(n, r.cause, e, t) : MM(n, r, e, t);
			}
			return NM(n, a, i, e, t);
		};
	}
	_rebuild(e, t, n) {
		let r = cN(this.types, e);
		return r === this.types && t === this.checks && n === this.encodingChecks ? this : new AM(r, this.options, this.annotations, t, void 0, this.context, n);
	}
	recur(e) {
		return this._rebuild(e, this.checks, this.encodingChecks);
	}
	flip(e) {
		return this._rebuild(e, this.encodingChecks, this.checks);
	}
	matchPart(e, t) {
		for (let n of this.types) {
			let r = n.matchPart(e, t);
			if (r !== void 0) return r;
		}
	}
	getExpected(e) {
		let t = this.annotations?.expected;
		if (typeof t == "string") return t;
		if (this.types.length === 0) return "never";
		let n = this.types.map((t) => {
			let n = SN(t);
			switch (n._tag) {
				case "Arrays": {
					let t = n.elements.filter(Sj);
					if (t.length > 0) return `${LM(n.isMutable)}[ ${t.map((t) => e(t) + RM(t.context?.isOptional)).join(", ")}, ... ]`;
					break;
				}
				case "Objects": {
					let t = n.propertySignatures.filter((e) => Sj(e.type));
					if (t.length > 0) return `{ ${t.map((t) => `${LM(t.type.context?.isMutable)}${jv(t.name)}${RM(t.type.context?.isOptional)}: ${e(t.type)}`).join(", ")}, ... }`;
					break;
				}
			}
			return e(n);
		});
		return Array.from(new Set(n)).join(" | ");
	}
};
function jM(e, t, n, r) {
	let i = IA(t);
	return i ? NE(new bA(e, [i], n, r)) : ME(t);
}
function MM(e, t, n, r) {
	return GO(t, (t) => jM(e, t, n, r));
}
function NM(e, t, n, r, i) {
	let a = {
		ast: e,
		parser: t,
		input: r,
		out: void 0,
		successes: e.options?.mode === "oneOf" ? [] : void 0,
		issues: void 0,
		options: i
	}, o = FM(a, n);
	if (!o) return a.out ? a.out : MO(new bA(e, a.issues ?? [], r, i));
	if (yw(o)) return PM(o, a);
	let s = !0;
	return EO(() => s ? (s = !1, PM(o, a)) : NM(e, t, n, r, i));
}
function PM(e, t) {
	return _k(e, (e) => t.out ? rA(t.out) ? z(t.input) : t.out : MO(new bA(t.ast, t.issues ?? [], t.input, t.options)));
}
var FM = /*#__PURE__*/ HT()({
	onItem(e, t) {
		return e.parser(t)(e.input, e.options);
	},
	step(e, t, n) {
		if (n._tag === "Failure") {
			let t = IA(n.cause);
			if (t === void 0) return n;
			e.issues ? e.issues.push(t) : e.issues = [t];
		} else {
			if (e.out && e.successes) return e.successes.push(e.ast.types[t]), NE(new xA(e.ast, e.successes, e.input, e.options));
			if (e.out = n, e.successes) e.successes.push(e.ast.types[t]);
			else return PE;
		}
	}
}), IM = /*#__PURE__*/ new AM([
	/*#__PURE__*/ new Hj("Infinity"),
	/*#__PURE__*/ new Hj("-Infinity"),
	/*#__PURE__*/ new Hj("NaN")
]);
function LM(e) {
	return e ? "" : "readonly ";
}
function RM(e) {
	return e ? "?" : "";
}
var zM = class extends jj {
	_tag = "Suspend";
	thunk;
	constructor(e, t, n, r, i) {
		if (n) throw Error("Cannot add checks to Suspend");
		super(t, void 0, r, i);
		let a;
		this.thunk = () => a ??= e();
	}
	getParser(e) {
		let t;
		return (n, r) => (t ??= e(this.thunk()))(n, r);
	}
	recur(e) {
		return new zM(() => e(this.thunk()), this.annotations, void 0, void 0, this.context);
	}
	getExpected(e) {
		return e(this.thunk());
	}
}, BM = class extends i_ {
	_tag = "Filter";
	run;
	annotations;
	aborted;
	constructor(e, t = void 0, n = !1) {
		super(), this.run = e, this.annotations = t, this.aborted = n;
	}
	annotate(e) {
		return new BM(this.run, {
			...this.annotations,
			...e
		}, this.aborted);
	}
	abort() {
		return new BM(this.run, this.annotations, !0);
	}
	and(e, t) {
		return new VM([this, e], t);
	}
}, VM = class extends i_ {
	_tag = "FilterGroup";
	checks;
	annotations;
	constructor(e, t = void 0) {
		super(), this.checks = e, this.annotations = t;
	}
	annotate(e) {
		return new VM(this.checks, {
			...this.annotations,
			...e
		});
	}
	and(e, t) {
		return new VM([this, e], t);
	}
};
function HM(e, t, n = !1) {
	return new BM((t, n, r) => wA(n, e(t, n, r), t, r), t, n);
}
function UM(e) {
	return HM((e) => globalThis.Number.isFinite(e), {
		expected: "a finite number",
		representation: {
			id: "effect/schema/isFinite",
			payload: null
		},
		toJsonSchema: () => ({ type: "number" }),
		toCode: () => ({ runtime: "Schema.isFinite()" }),
		arbitraryConstraint: { number: "finite" },
		...e
	});
}
var WM = /*#__PURE__*/ tN(qj, [/*#__PURE__*/ UM()]), GM = /*#__PURE__*/ new Dj(/*#__PURE__*/ new AM([WM, IM]), /*#__PURE__*/ new nj(/*#__PURE__*/ QA(), /*#__PURE__*/ GA((e) => globalThis.Number.isFinite(e) ? e : globalThis.String(e))));
function KM(e, t) {
	let n = new globalThis.RegExp(e), r = {
		source: n.source,
		flags: n.flags
	};
	return HM((e) => (n.lastIndex = 0, n.test(e)), {
		expected: `a string matching the RegExp ${r.source}`,
		representation: {
			id: "effect/schema/isPattern",
			payload: r
		},
		toJsonSchema: () => [{}, !0],
		arbitraryConstraint: { patterns: [r] },
		...t
	});
}
var qM = /*#__PURE__*/ new WeakMap();
function JM(e, t) {
	let n = Object.assign(Object.create(Object.getPrototypeOf(e)), e, t);
	return Reflect.ownKeys(t).every((e) => e === "context" || e === "encoding") && qM.set(n, YM(e)), n;
}
function YM(e) {
	let t = qM.get(e);
	if (t !== void 0) return t;
	if (e.encoding === void 0) return e;
	let n = Object.assign(Object.create(Object.getPrototypeOf(e)), e, { encoding: void 0 });
	return qM.set(e, n), n;
}
function XM(e, t) {
	return e.encoding === t ? e : JM(e, { encoding: t });
}
function ZM(e, t) {
	if (e.context === t) return e;
	let n = YM(e);
	return n.context === t && n.encoding === e.encoding ? n : JM(e, { context: t });
}
function QM(e) {
	return e.encoding ? QM(e.encoding[e.encoding.length - 1].to) : e;
}
function $M(e, t) {
	if (e.checks) {
		let n = e.checks[e.checks.length - 1];
		return eN(e, _S(e.checks.slice(0, -1), n.annotate(t)));
	}
	return JM(e, { annotations: {
		...e.annotations,
		...t
	} });
}
function eN(e, t) {
	if (e._tag === "Suspend" && t) throw Error("Cannot add checks to Suspend");
	return e.checks === t ? e : JM(e, { checks: t });
}
function tN(e, t) {
	return eN(e, mM(e.checks, t));
}
function nN(e, t) {
	let n = t(e.to);
	return n === e.to ? e : new Dj(n, e.transformation);
}
function rN(e, t) {
	let n = e, r = n[n.length - 1], i = nN(r, t);
	return i === r ? e : _S(e.slice(0, e.length - 1), i);
}
function iN(e) {
	return (t) => t.encoding ? XM(t, rN(t.encoding, e)) : t;
}
function aN(e, t) {
	function n(r) {
		if (r.encoding) {
			let e = r.encoding[r.encoding.length - 1];
			return t?.stopAt?.(e) ? r : XM(r, rN(r.encoding, n));
		}
		return e(r);
	}
	return m_(n);
}
function oN(e, t) {
	return sN(SN(e), t, e);
}
function sN(e, t, n) {
	let r = new Dj(e, t);
	return XM(n, n.encoding ? [...n.encoding, r] : [r]);
}
function cN(e, t) {
	let n;
	for (let r = 0; r < e.length; r++) {
		let i = e[r], a = t(i);
		if (n) n[r] = a;
		else if (a !== i) {
			n = Array(e.length);
			for (let t = 0; t < r; t++) n[t] = e[t];
			n[r] = a;
		}
	}
	return n ?? e;
}
function lN(e, t) {
	return ZM(e, e.context ? new kj(e.context.isOptional, e.context.isMutable, e.context.constructorDefault, {
		...e.context.annotations,
		...t
	}) : new kj(!1, !1, void 0, t));
}
var uN = /*#__PURE__*/ m_((e) => dN(ZM(e, e.context ? e.context.isOptional === !1 ? new kj(!0, e.context.isMutable, e.context.constructorDefault, e.context.annotations) : e.context : new kj(!0, !1)))), dN = /*#__PURE__*/ iN(uN), fN = /*#__PURE__*/ p_((e) => uN(new AM([e, Ij])));
function pN(e, t) {
	return ZM(e, e.context ? new kj(e.context.isOptional, e.context.isMutable, t, e.context.annotations) : new kj(!1, !1, t));
}
function mN(e, t, n) {
	return sN(e, n, t);
}
function hN(e) {
	let t = [], n = [];
	function r(e) {
		t.includes(e) || t.push(e);
	}
	function i(e) {
		switch (e._tag) {
			case "Literal":
				j_(e.literal) && r(e.literal);
				return;
			case "UniqueSymbol":
				r(e.symbol);
				return;
			case "Enum":
				for (let [, t] of e.enums) r(t);
				return;
			case "Never": return;
			case "Union":
				for (let t = 0; t < e.types.length; t++) i(e.types[t]);
				return;
			default: n.push(e);
		}
	}
	return i(e), {
		literals: t,
		parameters: n
	};
}
function gN(e, t) {
	let { literals: n, parameters: r } = hN(e);
	return new lM(n.map((e) => new iM(e, t)), r.map((e) => new cM(e, t)));
}
function _N(e) {
	return e.context?.isOptional ?? !1;
}
function vN(e) {
	return e.annotations?.["~structural"] === !0 || e._tag === "FilterGroup" && e.checks.every(vN);
}
function yN(e) {
	function t(e) {
		return vN(e) ? [e] : e._tag === "FilterGroup" ? e.checks.flatMap(t) : [];
	}
	let n = e.flatMap(t);
	return yS(n) ? n : void 0;
}
function bN(e) {
	let t = !0;
	function n(e) {
		return t = t && !e.encoding && !Ej(e), t && "recur" in e && e.recur(n), e;
	}
	return "recur" in e && e.recur(n), t;
}
var xN = /*#__PURE__*/ m_((e) => {
	let t = YM(e);
	if (t !== e) {
		let n = xN(t);
		return n === t && e.encoding === void 0 ? e : ZM(n, e.context);
	}
	let n = "recur" in e ? e.recur(xN) : e;
	return "encodingChecks" in n && n.encodingChecks ? JM(n, {
		encodingChecks: void 0,
		checks: mM(bN(e) ? n.encodingChecks : wj(n) || Tj(n) || bj(n) && n.typeParameters.length > 0 ? yN(n.encodingChecks) : void 0, n.checks)
	}) : n;
}), SN = /*#__PURE__*/ m_((e) => xN(wN(e)));
function CN(e, t) {
	let n = t, r = n.length, i = n[r - 1], a = [new Dj(wN(XM(e, void 0)), n[0].transformation.flip())];
	for (let e = 1; e < r; e++) a.unshift(new Dj(wN(n[e - 1].to), n[e].transformation.flip()));
	let o = wN(i.to);
	return o.encoding ? XM(o, [...o.encoding, ...a]) : XM(o, a);
}
var wN = /*#__PURE__*/ p_((e) => {
	if (e.encoding) return CN(e, e.encoding);
	let t = YM(e);
	if (t !== e) {
		let n = wN(t);
		return n === t ? e : ZM(n, e.context);
	}
	return "flip" in e ? e.flip(wN) : "recur" in e ? e.recur(wN) : e;
});
function TN(e, t) {
	let n = t === 0 ? nA : eA(t);
	return (r, i) => r === $k ? tA : r === t ? n : MO(new gA(e, r, i));
}
function EN(e, t) {
	return (n, r) => n === $k ? tA : t(n) ? nA : MO(new gA(e, n, r));
}
function DN(e, t, n) {
	let r = e.encodedParts, i = e.literals, a = t.length;
	for (let e = 0; e < i.length; e++) {
		let n = i[e];
		if (n && !t.includes(n)) return;
	}
	if (e.suffixLengths[0] > a) return;
	let o = Array(r.length), s;
	function c(l, u) {
		if (l === r.length) return u === a;
		if (s?.has(l * (a + 1) + u)) return !1;
		let d = r[l];
		if (l === r.length - 1) {
			let e = t.slice(u);
			if (d.matchPart(e, n) !== void 0) return o[l] = e, !0;
		} else if (d._tag === "Literal") {
			let e = i[l];
			if (t.startsWith(e, u) && c(l + 1, u + e.length)) return o[l] = e, !0;
		} else {
			let r = a - e.suffixLengths[l + 1], s = i[l + 1], f = s === void 0 ? r : t.lastIndexOf(s, r);
			for (; f >= u;) {
				let e = t.slice(u, f);
				if (d.matchPart(e, n) !== void 0 && c(l + 1, f)) return o[l] = e, !0;
				if (f === 0) break;
				f = s === void 0 ? f - 1 : t.lastIndexOf(s, f - 1);
			}
		}
		return s ??= /* @__PURE__ */ new Set(), s.add(l * (a + 1) + u), !1;
	}
	return c(0, 0) ? o : void 0;
}
var ON = /*#__PURE__*/ aN((e) => {
	switch (e._tag) {
		default: return e;
		case "Number": return e.toCodecStringTree();
		case "Union": return e.recur(ON);
	}
}), kN = /*#__PURE__*/ aN((e) => {
	switch (e._tag) {
		default: return e;
		case "Symbol":
		case "UniqueSymbol": return e.toCodecStringTree();
		case "Union": return e.recur(kN);
	}
}), AN = /*#__PURE__*/ aN((e) => {
	switch (e._tag) {
		default: return e;
		case "Number":
		case "Literal":
		case "Enum":
		case "BigInt": return e.toCodecStringTree();
		case "Union": return e.recur(AN);
	}
}), jN = /*#__PURE__*/ new globalThis.RegExp(`^${nM}$`), MN = /*#__PURE__*/ new globalThis.RegExp(`^(?:${nM}|Infinity|-Infinity|NaN)$`);
function NN(e) {
	return KM(jN, {
		expected: "a string representing a finite number",
		representation: {
			id: "effect/schema/isStringFinite",
			payload: null
		},
		toJsonSchema: () => ({ pattern: jN.source }),
		...e
	});
}
var PN = /*#__PURE__*/ tN(Wj, [/*#__PURE__*/ NN()]), FN = /*#__PURE__*/ new Dj(PN, uj), IN = /*#__PURE__*/ new Dj(/*#__PURE__*/ new AM([PN, IM]), uj), LN = /*#__PURE__*/ new globalThis.RegExp("^-?\\d+$");
function RN(e) {
	return KM(LN, {
		expected: "a string representing a bigint",
		representation: {
			id: "effect/schema/isStringBigInt",
			payload: null
		},
		toJsonSchema: () => ({ pattern: LN.source }),
		...e
	});
}
var zN = /*#__PURE__*/ new Dj(/* @__PURE__ */ tN(Wj, [/*#__PURE__*/ RN({ expected: "a string representing a bigint" })]), dj);
function BN(e, t, n, r, i) {
	for (let a = 0; a < e.length; a++) {
		let o = e[a];
		if (o._tag === "FilterGroup") {
			if (n = BN(o.checks, t, n, r, i), n && (i.errors !== "all" || n[n.length - 1].filter.aborted)) return n;
		} else {
			let e = o.run(t, r, i);
			if (e) {
				let r = new uA(o, e, t, i);
				if (n ? n.push(r) : n = [r], i.errors !== "all" || o.aborted) return n;
			}
		}
	}
	return n;
}
function VN(e) {
	if (!bj(e)) return;
	let t = e.annotations?.[Zk];
	return M_(t) ? t(e.typeParameters) : void 0;
}
function HN(e) {
	return e === null || typeof e == "string" || typeof e == "boolean" || typeof e == "number" && globalThis.Number.isFinite(e);
}
function UN(e) {
	return e === void 0 || typeof e == "string";
}
function WN(e, t) {
	let n = /* @__PURE__ */ new WeakMap(), r = [];
	outer: for (;;) {
		if (typeof e != "object" || !e) {
			if (!t(e)) return !1;
		} else {
			let t = e, i = n.get(t);
			if (i === !1) return !1;
			if (i === void 0) {
				let e = Array.isArray(t);
				if (!e) {
					let e = Object.getPrototypeOf(t);
					if (e !== null && e !== Object.prototype && Object.getPrototypeOf(e) !== null) return !1;
				}
				n.set(t, !1), r.push({
					value: t,
					keys: e ? t.length : Object.keys(t),
					index: 0
				});
			}
		}
		for (; r.length > 0;) {
			let t = r[r.length - 1], i = t.keys;
			if (typeof i == "number") {
				if (t.index < i) {
					e = t.value[t.index++];
					continue outer;
				}
			} else if (t.index < i.length) {
				e = t.value[i[t.index++]];
				continue outer;
			}
			n.set(t.value, !0), r.pop();
		}
		return !0;
	}
}
function GN(e) {
	return WN(e, HN);
}
var KN = /*#__PURE__*/ new Mj([], () => (e, t, n) => GN(e) ? nA : MO(new gA(t, e, n)), {
	representation: {
		id: "effect/schema/Json",
		payload: null
	},
	expected: "JSON value",
	toCodecJson: () => void 0,
	toCodecStringTree: () => JN
});
function qN(e) {
	return WN(e, UN);
}
var JN = /*#__PURE__*/ new Dj(/* @__PURE__ */ new Mj([], () => (e, t, n) => qN(e) ? nA : MO(new gA(t, e, n)), {
	expected: "StringTree",
	toCodecStringTree: () => void 0
}), /*#__PURE__*/ lj()), YN = (e, t, n) => rA(e) ? n(t) : _k(e, n);
function XN(e) {
	let t = ZN(e);
	return (e, n, r) => {
		try {
			return t(e, n, r);
		} catch (e) {
			return FO(e);
		}
	};
}
function ZN(e) {
	if (e._tag === "Middleware") return (t, n, r) => QN(rA(t) ? e.decode(eA(iA(n)), r) : e.decode(hk(t, iA), r));
	let t = e.decode;
	switch (t._tag) {
		case "Passthrough": return (e, t) => rA(e) ? eA(t) : e;
		case "Transform": {
			let e = (e) => e === $k ? tA : eA(t.transform(e));
			return (t, n) => YN(t, n, e);
		}
		case "TransformOptional": {
			let e = (e) => aA(t.transform(iA(e)));
			return (t, n) => YN(t, n, e);
		}
		case "TransformEffect": return (e, n, r) => YN(e, n, (e) => e === $k ? tA : t.transform(e, r));
		case "TransformOptionalEffect": return (e, n, r) => YN(e, n, (e) => QN(t.transform(iA(e), r)));
	}
}
var QN = (e) => _k(e, aA), $N = (e, t, n, r) => GO(r, (r) => PO(() => CD(r, (r) => new dA(e, r, t, n))));
function eP(e, t) {
	let n = XN(e.link.transformation), r;
	return (i, a) => {
		if (i === $k) return tA;
		if (e.isConstructed(i)) return nA;
		let o = (r ??= t(e.link.to))(i, a);
		return n(o, i, a);
	};
}
function tP(e, t) {
	let n = e.context.constructorDefault;
	return (r, i) => {
		if (r !== $k && r !== void 0) return t(r, i);
		let a = n;
		if (yw(a) && a._tag === "Success") {
			let e = t(a[$v], i);
			return rA(e) ? a : e;
		}
		return _k($N(e, r, i, a), (e) => {
			let n = t(e, i);
			return rA(n) ? eA(e) : n;
		});
	};
}
function nP(e, t) {
	let n = t(e);
	return e.context?.constructorDefault === void 0 ? n : tP(e, n);
}
function rP(e, t, n, r, i) {
	if (e._tag === "Declaration") for (let n of e.typeParameters) t(n);
	let a = n ? VN(e) : void 0, o = a ? eP(a, t) : r ?? e.getParser(t, n), s = e.checks, c = e.encoding, l = c?.map((e) => XN(e.transformation)), u = e.encodingChecks;
	if (!c && !s && !u) return o;
	let d, f = (t, n) => {
		let r = o(t, n);
		try {
			if (u && !n.disableChecks) {
				if (yw(r)) {
					if (r._tag === "Success") {
						let i = rA(r) ? t : r[$v];
						if (t !== $k && i !== $k) {
							let i = BN(u, t, void 0, e, n);
							i && (r = MO(new hA(e, i, t, n)));
						}
					}
				} else r = LO(r, (r) => {
					if (t !== $k && r !== $k) {
						let r = BN(u, t, void 0, e, n);
						if (r) return MO(new hA(e, r, t, n));
					}
					return z(r);
				});
			}
			if (s && !n.disableChecks) {
				if (yw(r)) {
					if (r._tag === "Success") {
						let i = rA(r) ? t : r[$v];
						if (i === $k) return r;
						let a = BN(s, i, void 0, e, n);
						a && (r = MO(new hA(e, a, i, n)));
					}
				} else r = LO(r, (t) => {
					if (t !== $k) {
						let r = BN(s, t, void 0, e, n);
						if (r) return MO(new hA(e, r, t, n));
					}
					return z(t);
				});
			}
			return r;
		} catch (e) {
			return FO(e);
		}
	}, p = i === void 0 ? f : i(f);
	return c ? (n, r) => {
		let i = d ??= c.map((e) => t(e.to)), a = n, o = i[i.length - 1](n, r);
		for (let e = c.length - 1; e >= 0; e--) if (o = l[e](o, a, r), e !== 0) {
			let t = i[e - 1];
			o._tag === "Success" ? (a = o[$v], o = t(a, r)) : o = _k(o, (e) => {
				let n = t(e, r);
				return rA(n) ? eA(e) : n;
			});
		}
		if (o._tag === "Success") {
			let e = o[$v], t = p(e, r);
			return rA(t) ? o : t;
		}
		return o = $N(e, n, r, o), _k(o, (e) => {
			let t = p(e, r);
			return rA(t) ? eA(e) : t;
		});
	} : p;
}
// ../../node_modules/.pnpm/effect@4.1.5_patch_hash=14a7acd734809d8dddbf2c19c4ec01fdd2ffae60a612de42b5ed29860216052a/node_modules/effect/dist/internal/schema/compilerRegistry.js
var iP = /*#__PURE__*/ Symbol(), aP = /*#__PURE__*/ new WeakMap(), oP = (e) => uP(e).parser, sP = (e) => uP(e).makeEffect, cP = (e) => nP(e, sP), lP = class {
	ast;
	constructor(e) {
		this.ast = e;
	}
	get decodeEffect() {
		return this.cachedDecodeEffect ??= rP(this.ast, oP);
	}
	get parser() {
		return this.decodeEffect;
	}
	get makeEffect() {
		return this.cachedMakeEffect ??= rP(this.ast, sP, cP);
	}
};
function uP(e) {
	let t = aP.get(e);
	if (t !== void 0) return t;
	let n = new lP(e);
	return aP.set(e, n), n;
}
// ../../node_modules/.pnpm/effect@4.1.5_patch_hash=14a7acd734809d8dddbf2c19c4ec01fdd2ffae60a612de42b5ed29860216052a/node_modules/effect/dist/SchemaParser.js
function dP(e) {
	let t = e.ast, n;
	return (e, r) => (n ??= CP(NP, xN(t)))(e, r?.disableChecks ? r?.parseOptions ? {
		...r.parseOptions,
		disableChecks: !0
	} : { disableChecks: !0 } : r?.parseOptions);
}
function fP(e) {
	let t = dP(e);
	return (e, n) => {
		let r = pk(t(e, n));
		return FE(r) ? kb(r.value) : (LA(r.cause, "Option adapter can only return none for schema issues"), Ob());
	};
}
function pP(e) {
	return kP(xN(e.ast));
}
function mP(e) {
	return gP(e.ast);
}
function hP(e) {
	{
		let t = wP(xP(e));
		return (e) => {
			let n = t(e, Oj);
			return FE(n) ? !0 : (LA(n.cause, "Type guard adapter can only return false for schema issues"), !1);
		};
	}
}
function gP(e) {
	let t = xN(e), n = (e) => (n = hP(t), n(e));
	return (e) => n(e);
}
function _P(e, t) {
	let n = xP(e.ast);
	return t === void 0 ? n : (e, r) => n(e, yP(t, r));
}
function vP(e, t) {
	return TP(_P(e, t));
}
var yP = (e, t) => t ? {
	...e,
	...t
} : e, bP = (e) => e === $k ? MO(new _A()) : z(e);
function xP(e) {
	return CP(MP, e);
}
function SP(e, t) {
	return rA(e) ? z(t) : yw(e) ? e["~effect/Effect/args"] === $k ? bP($k) : e : _k(e, bP);
}
function CP(e, t) {
	let n;
	return (r, i) => {
		let a = (n ??= e(t))(r, i ?? Oj);
		return rA(a) ? z(r) : yw(a) ? a["~effect/Effect/args"] === $k ? bP($k) : a : _k(a, bP);
	};
}
function wP(e) {
	return (t, n) => pk(e(t, n));
}
function TP(e) {
	let t = wP(e);
	return (e, n) => {
		let r = t(e, n);
		return FE(r) ? kb(r.value) : (LA(r.cause, "Option adapter can only return none for schema issues"), Ob());
	};
}
function EP(e, t) {
	let n = pk(e);
	if (FE(n)) return n.value;
	let r = LA(n.cause, t);
	throw Error("Schema validation failed", { cause: r });
}
var DP = "Constructor adapter can only throw schema issues";
function OP(e) {
	throw Error(DP, { cause: bD(e) });
}
function kP(e) {
	let t;
	return (n, r) => AP(t ??= uP(e), n, r);
}
function AP(e, t, n) {
	let r = n?.disableChecks ? n.parseOptions ? {
		...n.parseOptions,
		disableChecks: !0
	} : { disableChecks: !0 } : n?.parseOptions ?? Oj, i = e.make;
	if (i !== void 0 && t !== $k) {
		let e;
		try {
			e = i(t, r);
		} catch (e) {
			OP(e);
		}
		if (e !== iP && e !== $k) return e;
	}
	return EP(SP(e.makeEffect(t, r), t), DP);
}
function jP(e, t, n, r) {
	let i = uP(e), a = VN(e);
	if (a === void 0 || i.make !== void 0 || i.compiledMakeEffect !== void 0) return AP(i, t, n);
	if (a.isConstructed(t)) return t;
	let o = AP((i.resolve ?? uP)(a.link.to), t, n);
	try {
		return r(o);
	} catch (e) {
		OP(e);
	}
}
var MP = (e) => uP(e).parser, NP = (e) => uP(e).makeEffect, PP = "~effect/Schema/Schema", FP = /*#__PURE__*/ Symbol(), IP = {
	[PP]: PP,
	get make() {
		let e = pP(this);
		return Object.defineProperty(this, "make", {
			value: e,
			enumerable: !0
		}), e;
	},
	get makeEffect() {
		let e = dP(this);
		return Object.defineProperty(this, "makeEffect", {
			value: e,
			enumerable: !0
		}), e;
	},
	get makeOption() {
		let e = fP(this);
		return Object.defineProperty(this, "makeOption", {
			value: e,
			enumerable: !0
		}), e;
	},
	pipe() {
		return n_(this, arguments);
	},
	annotate(e) {
		return this.rebuild($M(this.ast, e));
	},
	annotateKey(e) {
		return this.rebuild(lN(this.ast, e));
	},
	check(...e) {
		return this.rebuild(tN(this.ast, e));
	},
	rebuild(e) {
		return LP(e, this[FP]);
	}
};
function LP(e, t) {
	function n() {}
	let r = Object.setPrototypeOf(n, IP);
	return t && (Object.hasOwn(t, "name") || Object.hasOwn(t, "length") || Object.hasOwn(t, "__proto__")) ? Object.defineProperties(r, Object.getOwnPropertyDescriptors({ ...t })) : Object.assign(r, t), r[FP] = t, r.ast = e, r;
}
var RP = /*#__PURE__*/ R(2, (e, t) => VP(e, (e, n) => BP(t, e) ? void 0 : [e, n])), zP = (e) => e;
function BP(e, t) {
	return e.some((e) => e === t || typeof e == "number" && String(e) === t);
}
function VP(e, t) {
	let n = {};
	for (let r of C_(e)) {
		let i = t(r, e[r]);
		if (i) {
			let [e, t] = i;
			w_(n, e, t);
		}
	}
	return n;
}
// ../../node_modules/.pnpm/effect@4.1.5_patch_hash=14a7acd734809d8dddbf2c19c4ec01fdd2ffae60a612de42b5ed29860216052a/node_modules/effect/dist/internal/schemaError.js
var HP = "~effect/Schema/SchemaError";
function UP(e) {
	return R_(e, "~effect/Schema/SchemaError") && e["~effect/Schema/SchemaError"] === "~effect/Schema/SchemaError";
}
({ ...Uv }), { ...Uv }, { ...Uv }, { ...Uv }, { ...Uv }, { ...Uv }, { ...Uv }, { ...Uv };
var WP = PP;
function GP() {
	return (e, t, n) => oF(new Mj(e.map(gM), (e) => t(e.map((e) => oF(e))), n));
}
function KP(e, t) {
	return GP()([], () => (t, n, r) => e(t) ? z(t) : MO(new gA(n, t, r)), t);
}
function qP(e) {
	return (t) => t.annotate(e);
}
function JP(e) {
	return (t) => t.rebuild(lN(t.ast, e));
}
var YP = class extends (/*#__PURE__*/ PS("SchemaError")) {
	[HP] = HP;
	constructor(e) {
		let t = Gv();
		Kv(0);
		try {
			super({ issue: e });
		} finally {
			Kv(t);
		}
	}
	get message() {
		return NA(this.issue);
	}
	toJSON() {
		return {
			_tag: this._tag,
			message: this.message
		};
	}
	[Bv]() {
		return this.toJSON();
	}
	toString() {
		return `SchemaError(${this.message})`;
	}
};
function XP(e) {
	return UP(e);
}
function ZP(e) {
	return yw(e) ? QP(e) : GO(e, (e) => PO(() => CD(e, (e) => new YP(e))));
}
function QP(e) {
	return FE(e) ? e : ME(CD(e.cause, (e) => new YP(e)));
}
function $P(e, t) {
	let n;
	for (let r of e.reasons) {
		if (!_D(r) || !XP(r.error)) throw new globalThis.Error(t, { cause: e });
		n ??= r.error;
	}
	if (n === void 0) throw new globalThis.Error(t, { cause: e });
	return n;
}
function eF(e) {
	let t = pk(e);
	if (FE(t)) return t.value;
	throw $P(t.cause, "Sync adapter can only throw schema errors");
}
var tF = mP;
function nF(e, t) {
	let n = _P(e, t);
	return (e, t) => ZP(n(e, t));
}
var rF = vP;
function iF(e, t) {
	let n = nF(e, t);
	return (e, t) => eF(n(e, t));
}
var aF = iF, oF = LP;
function sF(e) {
	return R_(e, WP) && e[WP] === WP;
}
var B = /*#__PURE__*/ zP((e) => oF(uN(e.ast), { schema: e })), V = /*#__PURE__*/ zP((e) => {
	let t = CF(e);
	return oF(fN(e.ast), { schema: t });
}), cF = /*#__PURE__*/ zP((e) => oF(xN(e.ast), { schema: e })), lF = /*#__PURE__*/ zP((e) => oF(SN(e.ast), { schema: e }));
function H(e) {
	let t = oF(new Hj(e), {
		literal: e,
		transform(n) {
			return t.pipe(AF(H(n), {
				decode: GA(() => n),
				encode: GA(() => e)
			}));
		}
	});
	return t;
}
function uF(e) {
	return e.map((e) => sF(e) ? e.ast : new Hj(e));
}
function dF(e) {
	return oF(new Bj(uF(e)), { parts: e });
}
var fF = /*#__PURE__*/ oF(Lj), pF = /*#__PURE__*/ oF(Nj), mF = /*#__PURE__*/ oF(Ij), U = /*#__PURE__*/ oF(Wj), hF = /*#__PURE__*/ oF(qj), W = /*#__PURE__*/ oF(Jj), gF = /*#__PURE__*/ oF(Yj);
function _F(e, t) {
	return oF(e, {
		fields: t,
		mapFields(e, t) {
			let n = e(this.fields);
			return _F(hM(n, t?.unsafePreserveChecks ? this.ast.checks : void 0), n);
		}
	});
}
function G(e) {
	return _F(hM(e, void 0), e);
}
function vF(e, t) {
	return oF(gN(e.ast, t.ast), {
		key: e,
		value: t
	});
}
function yF(e, t) {
	return oF(vM(e.ast, t.map(gM)), {
		schema: e,
		records: t
	});
}
var K = /*#__PURE__*/ zP((e) => oF(new Xj(!1, [], [e.ast]), { value: e })), bF = /*#__PURE__*/ zP((e) => oF(yM(e.ast), { schema: e }));
function xF(e, t) {
	return oF(e, {
		members: t,
		mapMembers(e, t) {
			let n = e(this.members);
			return xF(_M(n, this.ast.options, t?.unsafePreserveChecks ? this.ast.checks : void 0), n);
		}
	});
}
function SF(e, t) {
	return xF(_M(e, t, void 0), e);
}
function q(e) {
	let t = e.map(H);
	return oF(_M(t, void 0, void 0), {
		literals: e,
		members: t,
		mapMembers(e) {
			return SF(e(this.members));
		},
		pick(e) {
			return q(e);
		},
		transform(e) {
			return SF(t.map((t, n) => t.transform(e[n])));
		}
	});
}
var J = /*#__PURE__*/ zP((e) => SF([e, pF])), CF = /*#__PURE__*/ zP((e) => SF([e, mF]));
function wF(e) {
	return oF(new zM(() => e().ast));
}
function TF(...e) {
	return (t) => t.check(...e);
}
function EF(e) {
	return (t) => oF(t.ast, {
		schema: t,
		identifier: e
	});
}
function DF(e) {
	return (t) => oF(oN(t.ast, new ej(a_, e)), { schema: t });
}
function OF(e) {
	return kF(e);
}
function kF(e) {
	return (t) => DF(vk(e))(t);
}
function AF(e, t) {
	return (n) => oF(mN(n.ast, e.ast, t ? ij(t) : lj()), {
		from: n,
		to: e
	});
}
function jF() {
	return (e, t) => RF()(e, {
		decode: t,
		encode: HA
	});
}
function MF(e) {
	return (t) => oF(pN(t.ast, e), { schema: t });
}
function NF(e) {
	return yw(e) && e._tag === "Success" ? e : GO(e, (e) => PO(() => CD(e, (e) => e.issue)));
}
function PF(e, t) {
	let n = t?.encodingStrategy === "omit" ? YA() : WA();
	return (t) => B(lF(t)).pipe(AF(t, {
		decode: XA(NF(e)),
		encode: n
	}));
}
function Y(e, t) {
	let n = t?.encodingStrategy === "omit" ? YA() : WA();
	return (t) => V(lF(t)).pipe(AF(t, {
		decode: XA(NF(e)),
		encode: n
	}));
}
function FF(e) {
	return H(e).pipe(MF(z(e)));
}
function IF(e, t) {
	return G({
		_tag: FF(e),
		...t
	});
}
function LF(e, t) {
	return KP((t) => t instanceof e, t);
}
function RF() {
	return (e, t) => new Dj(e.ast, ij(t));
}
var zF = HM;
function BF(e, t) {
	let n = e.source, r = e.flags, i = /^[dg]*uy?$/.test(r), a = r === "" ? `new globalThis.RegExp(${kv(n)})` : `new globalThis.RegExp(${kv(n)}, ${kv(r)})`;
	return KM(e, {
		toJsonSchema: () => i ? { pattern: r.endsWith("y") ? `^(?:${n})` : n } : [{}, !0],
		toCode: () => ({ runtime: `Schema.isPattern(${a})` }),
		...t
	});
}
var VF = /*#__PURE__*/ oF(WM), HF = UM;
function UF(e) {
	let t = Tb(e.order), n = e.formatter ?? kv;
	return (r, i) => zF((e) => t(e, r), {
		expected: `a value greater than ${n(r)}`,
		arbitraryConstraint: {
			order: e.order,
			minimum: r,
			exclusiveMinimum: !0
		},
		...e.annotate?.(r),
		...i
	});
}
function WF(e) {
	let t = Db(e.order), n = e.formatter ?? kv;
	return (r, i) => zF((e) => t(e, r), {
		expected: `a value greater than or equal to ${n(r)}`,
		arbitraryConstraint: {
			order: e.order,
			minimum: r
		},
		...e.annotate?.(r),
		...i
	});
}
function GF(e) {
	let t = wb(e.order), n = e.formatter ?? kv;
	return (r, i) => zF((e) => t(e, r), {
		expected: `a value less than ${n(r)}`,
		arbitraryConstraint: {
			order: e.order,
			maximum: r,
			exclusiveMaximum: !0
		},
		...e.annotate?.(r),
		...i
	});
}
function KF(e) {
	let t = Eb(e.order), n = e.formatter ?? kv;
	return (r, i) => zF((e) => t(e, r), {
		expected: `a value less than or equal to ${n(r)}`,
		arbitraryConstraint: {
			order: e.order,
			maximum: r
		},
		...e.annotate?.(r),
		...i
	});
}
function qF(e) {
	let t = Db(e.order), n = Tb(e.order), r = Eb(e.order), i = wb(e.order), a = e.formatter ?? kv;
	return (o, s) => {
		let c = o.exclusiveMinimum ? n : t, l = o.exclusiveMaximum ? i : r;
		return zF((e) => c(e, o.minimum) && l(e, o.maximum), {
			expected: `a value between ${a(o.minimum)}${o.exclusiveMinimum ? " (excluded)" : ""} and ${a(o.maximum)}${o.exclusiveMaximum ? " (excluded)" : ""}`,
			arbitraryConstraint: {
				order: e.order,
				minimum: o.minimum,
				maximum: o.maximum,
				...o.exclusiveMinimum && { exclusiveMinimum: !0 },
				...o.exclusiveMaximum && { exclusiveMaximum: !0 }
			},
			...e.annotate?.(o),
			...s
		});
	};
}
function JF(e) {
	if (!globalThis.Number.isFinite(e)) throw new globalThis.RangeError(`Expected a finite number, got ${kv(e)}`);
	return e;
}
var YF = /*#__PURE__*/ UF({
	order: Sb,
	annotate: (e) => ({
		representation: {
			id: "effect/schema/isGreaterThan",
			payload: { exclusiveMinimum: JF(e) }
		},
		toJsonSchema: () => ({ exclusiveMinimum: e }),
		toCode: () => ({ runtime: `Schema.isGreaterThan(${kv(e)})` })
	})
}), XF = /*#__PURE__*/ WF({
	order: Sb,
	annotate: (e) => ({
		representation: {
			id: "effect/schema/isGreaterThanOrEqualTo",
			payload: { minimum: JF(e) }
		},
		toJsonSchema: () => ({ minimum: e }),
		toCode: () => ({ runtime: `Schema.isGreaterThanOrEqualTo(${kv(e)})` })
	})
}), ZF = /*#__PURE__*/ GF({
	order: Sb,
	annotate: (e) => ({
		representation: {
			id: "effect/schema/isLessThan",
			payload: { exclusiveMaximum: JF(e) }
		},
		toJsonSchema: () => ({ exclusiveMaximum: e }),
		toCode: () => ({ runtime: `Schema.isLessThan(${kv(e)})` })
	})
}), QF = /*#__PURE__*/ KF({
	order: Sb,
	annotate: (e) => ({
		representation: {
			id: "effect/schema/isLessThanOrEqualTo",
			payload: { maximum: JF(e) }
		},
		toJsonSchema: () => ({ maximum: e }),
		toCode: () => ({ runtime: `Schema.isLessThanOrEqualTo(${kv(e)})` })
	})
}), $F = /*#__PURE__*/ qF({
	order: Sb,
	annotate: (e) => {
		let t = e.exclusiveMinimum ? !0 : void 0, n = e.exclusiveMaximum ? !0 : void 0;
		return {
			representation: {
				id: "effect/schema/isBetween",
				payload: {
					minimum: JF(e.minimum),
					maximum: JF(e.maximum),
					...t && { exclusiveMinimum: t },
					...n && { exclusiveMaximum: n }
				}
			},
			toJsonSchema: () => ({
				[t ? "exclusiveMinimum" : "minimum"]: e.minimum,
				[n ? "exclusiveMaximum" : "maximum"]: e.maximum
			}),
			toCode: () => ({ runtime: `Schema.isBetween({ minimum: ${kv(e.minimum)}, maximum: ${kv(e.maximum)}, exclusiveMinimum: ${kv(t)}, exclusiveMaximum: ${kv(n)} })` })
		};
	}
});
function eI(e) {
	return zF((e) => globalThis.Number.isSafeInteger(e), {
		expected: "an integer",
		representation: {
			id: "effect/schema/isInt",
			payload: null
		},
		toJsonSchema: () => ({
			type: "integer",
			minimum: globalThis.Number.MIN_SAFE_INTEGER,
			maximum: globalThis.Number.MAX_SAFE_INTEGER
		}),
		toCode: () => ({ runtime: "Schema.isInt()" }),
		arbitraryConstraint: { number: "integer" },
		...e
	});
}
var tI = /*#__PURE__*/ hF.check(/*#__PURE__*/ eI());
function nI(e, t) {
	return e = aI(e), rI(e, Math.ceil(e / 2), t);
}
function rI(e, t, n) {
	return zF((t) => t.length >= e, {
		expected: `a value with a length of at least ${e}`,
		representation: {
			id: "effect/schema/isMinLength",
			payload: { minLength: e }
		},
		toJsonSchema: ({ type: n }) => n === "string" ? e <= 1 ? { minLength: t } : [{ minLength: t }, !0] : n === "array" ? { minItems: e } : n === void 0 ? [{
			minLength: t,
			minItems: e
		}, !0] : [{}, !0],
		toCode: () => ({ runtime: `Schema.isMinLength(${e})` }),
		[Yk]: !0,
		arbitraryConstraint: { minLength: e },
		...n
	});
}
function iI(e) {
	return rI(1, 1, e);
}
function X(e, t) {
	return e = aI(e), zF((t) => t.length <= e, {
		expected: `a value with a length of at most ${e}`,
		representation: {
			id: "effect/schema/isMaxLength",
			payload: { maxLength: e }
		},
		toJsonSchema: ({ type: t }) => t === "string" ? e === 0 ? { maxLength: e } : [{ maxLength: e }, !0] : t === "array" ? { maxItems: e } : t === void 0 ? [{
			maxLength: e,
			maxItems: e
		}, !0] : [{}, !0],
		toCode: () => ({ runtime: `Schema.isMaxLength(${e})` }),
		[Yk]: !0,
		arbitraryConstraint: { maxLength: e },
		...t
	});
}
function aI(e) {
	if (!globalThis.Number.isFinite(e)) throw new globalThis.RangeError(`Expected a finite number, got ${e}`);
	return Math.max(0, Math.floor(e));
}
var oI = /*#__PURE__*/ U.check(/*#__PURE__*/ iI()), sI = (e) => +(e?.includeStack === !0) | (e?.excludeCause === !0 ? 2 : 0), cI = (e) => {
	switch (e) {
		case 0: return;
		case 1: return { includeStack: !0 };
		case 2: return { excludeCause: !0 };
		case 3: return {
			includeStack: !0,
			excludeCause: !0
		};
	}
}, lI = [];
function uI(e) {
	let t = sI(e), n = lI[t];
	if (n !== void 0) return n;
	let r = jI.pipe(AF(fF, vj(cI(t))));
	return lI[t] = r, r;
}
globalThis.RegExp, globalThis.URL, globalThis.File, globalThis.URLSearchParams, globalThis.Uint8Array;
var dI = /*#__PURE__*/ aj({
	decode: (e, t) => Nb(Gk(e), {
		onNone: () => MO(new _A({ expected: "a valid UTC DateTime string" }, e, t)),
		onSome: (e) => z(Kk(e))
	}),
	encode: (e) => z(qk(e))
}), fI = -864e13, pI = 864e13;
function mI(e, t, n) {
	let r = Math.max(t, e?.minimum === void 0 ? t : e.minimum.epochMilliseconds + +(e.exclusiveMinimum === !0)), i = Math.min(n, e?.maximum === void 0 ? n : e.maximum.epochMilliseconds - +(e.exclusiveMaximum === !0));
	return r <= i ? [r, i] : [t, n];
}
function hI(e, t) {
	return tI.check($F({
		minimum: e,
		maximum: t
	}));
}
var gI = /*#__PURE__*/ KP((e) => Hk(e) && Uk(e), {
	representation: {
		id: "effect/schema/DateTimeUtc",
		payload: null
	},
	toCode: () => ({
		runtime: "Schema.DateTimeUtc",
		Type: "DateTime.Utc",
		importDeclarations: ["import * as DateTime from \"effect/DateTime\""]
	}),
	expected: "DateTime.Utc",
	toCodecArbitrary: ({ constraint: e }) => {
		let [t, n] = mI(e, fI, pI);
		return jF()(hI(t, n), GA(Wk));
	},
	toCodecJson: () => RF()(U, dI),
	toFormatter: () => (e) => e.toString()
}), _I = /*#__PURE__*/ oj({
	decode: (e) => tS(e),
	encode: (e) => iS(e)
}), vI = /*#__PURE__*/ KP(Yx, {
	representation: {
		id: "effect/schema/Duration",
		payload: null
	},
	toCode: () => ({
		runtime: "Schema.Duration",
		Type: "Duration.Duration",
		importDeclarations: ["import * as Duration from \"effect/Duration\""]
	}),
	expected: "Duration",
	toCodecJson: () => RF()(SF([
		G({ _tag: H("Infinity") }),
		G({ _tag: H("NegativeInfinity") }),
		G({
			_tag: H("Nanos"),
			value: gF
		}),
		G({
			_tag: H("Millis"),
			value: tI
		})
	]), oj({
		decode: (e) => {
			switch (e._tag) {
				case "Infinity": return Qx;
				case "NegativeInfinity": return $x;
				case "Nanos": return eS(e.value);
				case "Millis": return tS(e.value);
			}
		},
		encode: (e) => {
			switch (e.value._tag) {
				case "Infinity": return { _tag: "Infinity" };
				case "NegativeInfinity": return { _tag: "NegativeInfinity" };
				case "Nanos": return {
					_tag: "Nanos",
					value: e.value.nanos
				};
				case "Millis": return {
					_tag: "Millis",
					value: e.value.millis
				};
			}
		}
	}))
}), yI = /*#__PURE__*/ hF.pipe(/*#__PURE__*/ AF(vI, _I));
function bI(e) {
	return oF(GP()([e], ([e]) => (t, n, r) => Ab(t) ? jb(t) ? wO : gk(_P(e)(t.value, r), {
		onSuccess: kb,
		onFailure: (e) => vA(n, "value", e, t, r)
	}) : MO(new gA(n, t, r)), {
		representation: {
			id: "effect/schema/Option",
			payload: null
		},
		toCode: ({ typeParameters: e }) => ({
			runtime: `Schema.Option(${e[0].runtime})`,
			Type: `Option.Option<${e[0].Type}>`,
			importDeclarations: ["import * as Option from \"effect/Option\""]
		}),
		expected: "Option",
		toCodec: ([e]) => RF()(SF([G({
			_tag: H("Some"),
			value: e
		}), G({ _tag: H("None") })]), oj({
			decode: (e) => e._tag === "None" ? Ob() : kb(e.value),
			encode: (e) => Mb(e) ? {
				_tag: "Some",
				value: e.value
			} : { _tag: "None" }
		}))
	}).ast, { value: e });
}
var xI = /*#__PURE__*/ globalThis.Symbol.for("immer-draftable"), SI = {};
function CI(e, t, n, r, i) {
	let a = DI(n, t, r), o = EI(t), s = class extends e {
		constructor(...[e, t]) {
			let r = t?.["~payload"], i = r?.token === SI ? r.value : n.make(e ?? {}, t);
			super(i, {
				...t,
				disableChecks: !0,
				"~payload": {
					token: SI,
					value: i
				}
			});
		}
		static [WP] = WP;
		get [o]() {
			return o;
		}
		static [xI] = !0;
		static identifier = t;
		static fields = n.fields;
		static get ast() {
			return a(this).ast;
		}
		static pipe() {
			return n_(this, arguments);
		}
		static rebuild(e) {
			return a(this).rebuild(e);
		}
		static make(e, t) {
			return jP(xN(a(this).ast), e ?? {}, t, (e) => wI(this, e));
		}
		static makeOption(e, t) {
			return fP(a(this))(e ?? {}, t);
		}
		static makeEffect(e, t) {
			return a(this).makeEffect(e ?? {}, t);
		}
		static annotate(e) {
			return this.rebuild($M(this.ast, e));
		}
		static annotateKey(e) {
			return this.rebuild(lN(this.ast, e));
		}
		static check(...e) {
			return this.rebuild(tN(this.ast, e));
		}
		static extend(e) {
			return (t, r) => {
				let a = OI(t) ? t : G(t), o = {
					...n.fields,
					...a.fields
				}, s = hM(o, n.ast.checks, { identifier: e });
				return CI(this, e, _F(tN(s, a.ast.checks), o), r, i);
			};
		}
		static mapFields(e, t) {
			return n.mapFields(e, t);
		}
	};
	return i !== void 0 && Object.assign(s.prototype, i(t)), s;
}
function wI(e, t) {
	return new e(t, { "~payload": {
		token: SI,
		value: t
	} });
}
function TI(e) {
	return new nj(GA((t) => wI(e, t)), WA());
}
function EI(e) {
	return `~effect/Schema/Class/${e}`;
}
function DI(e, t, n) {
	let r;
	return (i) => {
		if (r !== void 0) return r;
		let a = EI(t), o = (e) => e instanceof i || R_(e, a), s = TI(i);
		return r = AF(oF(new Mj([e.ast], () => (e, t, n) => o(e) ? z(e) : MO(new gA(t, e, n)), {
			identifier: t,
			[Zk]: ([e]) => ({
				isConstructed: o,
				link: new Dj(e, s)
			}),
			toCodec: ([e]) => new Dj(e.ast, s),
			toEquivalence: ([e]) => e,
			toFormatter: ([e]) => (t) => `${i.identifier}(${e(t)})`,
			[Xk]: SM(e.ast),
			...n
		})), s)(e);
	};
}
function OI(e) {
	return sF(e);
}
var kI = (e) => (t, n) => CI(Vy, e, OI(t) ? t : G(t), n, (e) => ({ name: e })), AI = (e) => (t, n, r) => {
	let i = OI(n) ? n.mapFields((e) => ({
		_tag: FF(t),
		...e
	}), { unsafePreserveChecks: !0 }) : IF(t, n);
	return kI(e ?? t)(i, r);
}, jI = /*#__PURE__*/ oF(/*#__PURE__*/ $M(KN, { toCode: () => ({
	runtime: "Schema.Json",
	Type: "Schema.Json"
}) })), MI = (e) => {
	let t = e.trim();
	return t.length === e.length ? e : t;
}, NI = U.pipe(AF(U, aj({
	decode: (e) => z(MI(e)),
	encode: (e) => z(MI(e))
}))), PI = zF((e) => e.trim().length > 0, {
	expected: "a non-blank string",
	toJsonSchema: () => [{ minLength: 1 }, !0],
	arbitraryConstraint: { minLength: 1 }
}), Z = NI.check(PI);
function FI(e) {
	let t = 0, n = e.length;
	for (; t < n && II(e.charCodeAt(t));) t++;
	for (; n > t && II(e.charCodeAt(n - 1));) n--;
	return n - t === e.length ? e : e.slice(t, n);
}
function II(e) {
	return e === 32 || e >= 9 && e <= 13;
}
var LI = zF((e) => FI(e).length > 0, {
	expected: "a non-blank string",
	toJsonSchema: () => [{ minLength: 1 }, !0],
	arbitraryConstraint: { minLength: 1 }
}), RI = U.pipe(AF(U, aj({
	decode: (e) => z(FI(e)),
	encode: (e) => z(FI(e))
}))).check(LI), zI = tI.check(XF(0)), BI = tI.check(XF(1));
tI.check($F({
	minimum: 1,
	maximum: 65535
})), q([
	"time_window",
	"key_mismatch",
	"request_mismatch",
	"token_mismatch",
	"replay",
	"invalid_proof"
]);
var VI = U, HI = (e) => {
	let t = rF(e);
	return B(fF).pipe(AF(B(CF(e)), sj({
		decode: (e) => Mb(e) && Mb(t(e.value)) ? kb(e.value) : Ob(),
		encode: (e) => Mb(e) && e.value !== void 0 ? e : Ob()
	})));
}, UI = (e) => {
	let t = rF(e);
	return fF.pipe(AF(J(e), oj({
		decode: (e) => Mb(t(e)) ? e : null,
		encode: (e) => e
	})));
}, WI = (e) => {
	let t = rF(e);
	return B(fF).pipe(AF(J(e), sj({
		decode: (e) => kb(Mb(e) && Mb(t(e.value)) ? e.value : null),
		encode: (e) => Mb(e) && e.value !== null ? kb(e.value) : Ob()
	})));
}, GI = fF.pipe(AF(mF, {
	decode: zA(void 0),
	encode: WA()
})), KI = (e) => K(SF([e, GI]).pipe(OF(() => TO(void 0)))).pipe(AF(K(CF(cF(e)).pipe(OF(() => TO(void 0)))).check(zF((e) => {
	for (let t = 0; t < e.length; t++) if (e[t] === void 0) return !1;
	return !0;
}, { expected: "an array without holes" }, !0)), oj({
	decode: (e) => e.filter((e) => e !== void 0),
	encode: (e) => e.filter((e) => e !== void 0)
}))), qI = class {
	tag;
	value;
	constructor(e, t) {
		this.tag = e, this.value = t;
	}
}, JI = (e, t) => {
	let n = XI(e, t), r = G({ [t]: U.check(zF((e) => !n.has(e) || `A known ${t} must decode in full.`)) }).pipe(AF(LF(qI), {
		decode: GA((e) => new qI(t, e[t])),
		encode: VA(() => `Unknown ${t} values are never sent.`)
	}));
	return SF([...e, r]);
}, YI = (e) => e instanceof qI, XI = (e, t) => {
	let n = /* @__PURE__ */ new Set();
	for (let r of e) {
		let e = r.fields[t];
		for (let r of e?.literals ?? [e?.literal]) {
			if (typeof r != "string") throw Error(`Every ForwardCompatibleUnion member needs a string literal ${t}.`);
			n.add(r);
		}
	}
	return n;
}, ZI = (e) => Z.pipe(EF(e)), QI = ZI("ThreadId"), $I = ZI("ProjectId"), eL = ZI("EnvironmentId"), tL = ZI("CommandId");
ZI("EventId");
var nL = ZI("MessageId");
ZI("TurnId"), ZI("RunId"), ZI("RunAttemptId"), ZI("NodeId"), ZI("GuestShareId"), ZI("GuestMessageId"), ZI("AuthSessionId"), zI.pipe(EF("RpcClientId")), q([
	"web",
	"desktop",
	"mobile",
	"cli"
]), q([
	"macOS",
	"Windows",
	"Linux",
	"iOS",
	"Android",
	"ChromeOS",
	"other",
	"unknown"
]), q([
	"desktop",
	"phone",
	"tablet",
	"unknown"
]), q(["hosted", "server"]), q([
	"direct",
	"ssh",
	"relay",
	"unknown"
]), ZI("ProviderItemId"), ZI("ProviderSessionId"), ZI("ProviderThreadId"), ZI("ProviderTurnId"), ZI("TurnItemId"), ZI("RuntimeRequestId"), ZI("ScheduledTaskId"), ZI("SecretRef"), ZI("ApprovalRequestId"), ZI("CheckpointRef"), ZI("CheckpointId"), ZI("CheckpointScopeId"), ZI("ContextHandoffId"), ZI("ContextTransferId"), ZI("RawEventId"), ZI("PlanId");
// ../contracts/src/chatAttachment.ts
var rL = 10485760, iL = 52428800, aL = 14e6, oL = Z.check(X(128), BF(/^[a-z0-9_-]+$/i)), sL = 32e3, cL = 1e4, lL = G({
	x: zI,
	y: zI,
	width: BI,
	height: BI
}), uL = G({
	active: V(W),
	busy: V(W),
	checked: V(q([
		"on",
		"off",
		"mixed"
	])),
	editable: V(W),
	enabled: V(W),
	expanded: V(W),
	focused: V(W),
	selected: V(W),
	visible: V(W)
}), dL = G({
	role: Z.check(X(100)),
	name: B(Z.check(X(1e3))),
	value: B(Z.check(X(8e3))),
	description: B(Z.check(X(2e3))),
	bounds: J(lL),
	state: B(uL),
	actions: B(bF(K(Z.check(X(100)))).check(X(32))),
	children: bF(K(wF(() => dL))).check(X(cL))
}), fL = SF([G({
	format: H("flat-text"),
	text: Z.check(X(sL)),
	truncated: W
}), G({
	format: H("element-tree"),
	coordinateSpace: H("captured-image"),
	imageSize: G({
		width: BI,
		height: BI
	}),
	truncated: W,
	root: dL
})]).check(zF((e) => {
	if (e.format === "flat-text") return;
	let t = 0, n = [e.root];
	for (; n.length > 0;) {
		let e = n.pop();
		if (t += 1, t > 1e4) return `Accessibility trees must not exceed ${cL} nodes.`;
		n.push(...e.children);
	}
	return JSON.stringify(e).length <= 32e3 || "Accessibility trees must not exceed 32000 serialized characters.";
})), pL = G({
	kind: H("snap-shot"),
	capturedAt: VI,
	appName: Z.check(X(255)),
	windowTitle: NI.check(X(1e3)),
	accessibleText: V(Z.check(X(sL))),
	accessibility: V(fL),
	appIdentifier: V(Z.check(X(255))),
	appIconDataUrl: V(Z.check(X(1e5), BF(/^data:image\/png;base64,/i)))
}), mL = G({
	type: H("image"),
	id: oL,
	name: Z.check(X(255)),
	mimeType: Z.check(X(100), BF(/^image\//i)),
	sizeBytes: zI.check(QF(rL)),
	source: V(pL)
}), hL = IF("pasted-text", {}), gL = G({
	type: H("file"),
	id: oL,
	name: Z.check(X(255)),
	mimeType: Z.check(X(100)),
	sizeBytes: zI.check(XF(1), QF(iL)),
	source: V(hL)
}), _L = G({
	type: Z.check(X(50), BF(/^(?!(?:image|file)$)/)),
	id: oL,
	name: Z.check(X(255)),
	mimeType: Z.check(X(100)),
	sizeBytes: zI
}), vL = G({
	id: V(oL),
	type: H("image"),
	name: Z.check(X(255)),
	mimeType: Z.check(X(100), BF(/^image\//i)),
	sizeBytes: zI.check(QF(rL)),
	dataUrl: Z.check(X(aL)),
	source: V(pL)
}), yL = SF([
	mL,
	gL,
	_L
]);
G({
	threadId: QI,
	messageId: nL,
	attachments: K(SF([vL]))
}), G({ attachments: K(yL) }), AI()("PersistChatAttachmentsError", {
	message: U,
	cause: V(uI())
});
// ../contracts/src/secretReference.ts
var bL = Z.check(X(64), BF(/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/)), xL = bL.pipe(EF("SecretProviderId")), SL = G({
	provider: xL,
	reference: Z.check(X(1024), BF(/^[^\r\n]+$/))
}), CL = 64, wL = /^[a-zA-Z][a-zA-Z0-9_-]*$/, TL = 128, EL = /^[a-zA-Z_][a-zA-Z0-9_]*$/, DL = Z.check(X(CL), BF(wL)), OL = DL.pipe(EF("ProviderDriverKind"));
tF(OL);
var kL = DL.pipe(EF("ProviderInstanceId")), AL = Z.check(X(TL), BF(EL)), jL = G({
	name: AL,
	value: SF([U, SL]),
	sensitive: W,
	valueRedacted: B(W)
}), ML = K(G({
	name: AL,
	value: U.pipe(Y(z(""))),
	sensitive: W.pipe(Y(z(!1))),
	valueRedacted: B(W),
	secret: B(SL)
}).pipe(AF(cF(jL), oj({
	decode: ({ secret: e, ...t }) => e === void 0 ? t : {
		...t,
		value: e,
		sensitive: !0
	},
	encode: ({ value: e, ...t }) => typeof e == "string" ? {
		...t,
		value: e
	} : {
		...t,
		value: "",
		secret: e
	}
})))), NL = G({
	driver: OL,
	displayName: V(Z),
	accentColor: V(Z),
	environment: B(ML),
	enabled: B(W),
	showInPicker: B(W),
	config: B(fF)
});
SF([
	G({
		operation: H("create"),
		instanceId: kL,
		instance: NL
	}),
	G({
		operation: H("upsert"),
		instanceId: kL,
		instance: NL
	}),
	G({
		operation: H("remove"),
		instanceId: kL
	})
]), vF(kL, NL);
var PL = (e) => kL.make(e);
q(["select", "boolean"]);
var FL = G({
	id: Z,
	label: Z,
	description: V(Z),
	isDefault: V(W)
}), IL = {
	id: Z,
	label: Z,
	description: V(Z)
}, LL = SF([G({
	...IL,
	type: H("select"),
	options: K(FL),
	currentValue: V(Z),
	promptInjectedValues: V(K(Z)),
	role: V(H("reasoning"))
}), G({
	...IL,
	type: H("boolean"),
	currentValue: V(W)
})]), RL = G({
	id: Z,
	value: SF([Z, W])
}), zL = vF(U, fF).pipe(AF(K(RL), aj({
	decode: (e) => z(VL(e)),
	encode: (e) => z(HL(e))
}))), BL = SF([K(RL), zL]);
function VL(e) {
	let t = [];
	for (let [n, r] of Object.entries(e)) {
		let e = typeof n == "string" ? n.trim() : "";
		if (e.length !== 0) {
			if (typeof r == "string") {
				let n = r.trim();
				n.length > 0 && t.push({
					id: e,
					value: n
				});
			} else typeof r == "boolean" && t.push({
				id: e,
				value: r
			});
		}
	}
	return t;
}
function HL(e) {
	let t = {};
	for (let { id: n, value: r } of e) t[n] = r;
	return t;
}
var UL = G({ optionDescriptors: V(K(LL)) }), WL = SF([U, G({
	slug: Z,
	name: V(Z),
	capabilities: V(UL)
})]), GL = OL.make("codex"), KL = OL.make("claudeAgent"), qL = OL.make("cursor"), JL = OL.make("grok"), YL = OL.make("fx"), XL = OL.make("kiro"), ZL = OL.make("muse"), QL = OL.make("pi"), $L = OL.make("acpRegistry"), eR = OL.make("opencode"), tR = "gpt-6-luna";
OL.make("antigravity"), OL.make("antigravity");
var nR = {
	[OL.make("antigravity")]: "Antigravity",
	[GL]: "Codex",
	[KL]: "Claude",
	[qL]: "Cursor",
	[JL]: "Grok",
	[YL]: "fx",
	[XL]: "Kiro",
	[ZL]: "Muse Code",
	[$L]: "ACP Registry",
	[QL]: "Pi",
	[eR]: "OpenCode"
}, rR = Z.check(X(128), BF(/^[a-z0-9][a-z0-9._-]*$/)), iR = "cdn.agentclientprotocol.com", aR = /^[a-z0-9][a-z0-9._-]*$/;
function oR(e) {
	return e == null || !aR.test(e) ? null : `https://${iR}/registry/v1/latest/${e}.svg`;
}
function sR(e) {
	if (!e) return null;
	try {
		let t = new URL(e);
		return t.protocol !== "https:" || t.hostname !== iR || t.port !== "" || t.username !== "" || t.password !== "" ? null : t.href;
	} catch {
		return null;
	}
}
var cR = q([
	"binary",
	"npx",
	"uvx"
]), lR = q(["sha256", "registry"]);
G({
	query: NI.check(X(120)),
	limit: V(tI.check($F({
		minimum: 1,
		maximum: 512
	})))
});
var uR = U.check(X(2048));
G({ agents: K(G({
	id: rR,
	name: Z.check(X(160)),
	version: Z.check(X(128)),
	description: U.check(X(1024)),
	authors: K(U.check(X(256))).check(X(16)),
	license: J(U.check(X(128))),
	website: J(uR),
	repository: J(uR),
	icon: J(uR),
	distribution: cR,
	integrity: lR
})).check(X(512)) }), G({ agentId: rR }), G({
	agentId: rR,
	version: Z.check(X(128)),
	distribution: cR,
	prepared: H(!0)
}), G({ agentId: rR }), G({
	agentId: rR,
	removed: W
});
var dR = Z.check(X(256)), fR = J(U.check(X(1024))), pR = G({
	id: dR,
	name: dR,
	description: fR,
	type: q([
		"agent",
		"env_var",
		"terminal"
	]),
	command: B(U.check(X(2048))),
	envVarNames: B(K(dR).check(X(16))),
	link: B(uR)
}), mR = G({
	elicitationId: dR,
	url: uR,
	message: U.check(X(1024)),
	createdAt: B(U.check(X(128))),
	expiresAt: B(U.check(X(128)))
});
G({
	instanceId: kL,
	elicitationId: dR
}), G({ accepted: W });
var hR = Z.check(X(1024)), gR = Z.check(X(4096)), _R = G({
	sessionId: hR,
	cwd: gR,
	additionalDirectories: K(gR).check(X(32)),
	title: J(U.check(X(1024))),
	updatedAt: J(U.check(X(128))),
	importedThreadId: J(QI),
	nativeHistoryPending: B(W)
});
G({
	instanceId: kL,
	projectId: $I,
	cursor: B(U.check(X(2048)))
}), G({
	sessions: K(_R).check(X(256)),
	nextCursor: J(U.check(X(2048))),
	canLoad: W,
	canResume: W,
	canDelete: W
}), G({
	instanceId: kL,
	projectId: $I,
	sessionId: hR,
	title: B(J(Z.check(X(1024)))),
	updatedAt: B(J(Z.check(X(128))))
}), G({
	threadId: QI,
	imported: W
}), G({
	instanceId: kL,
	projectId: $I,
	sessionId: hR
}), G({ deleted: H(!0) });
var vR = Z.check(X(256)), yR = Z.check(X(64)), bR = G({
	providerId: vR,
	supported: K(yR).check(X(16)),
	required: W,
	current: J(G({
		apiType: yR,
		baseUrl: uR
	}))
});
G({
	instanceId: kL,
	projectId: $I
}), G({ providers: K(bR).check(X(64)) }), G({
	instanceId: kL,
	projectId: $I,
	providerId: vR,
	apiType: yR,
	baseUrl: uR,
	headers: B(vF(Z.check(X(128)), U.check(X(8192))))
}), G({ configured: H(!0) }), G({
	instanceId: kL,
	projectId: $I,
	providerId: vR
}), G({ disabled: H(!0) }), G({ instanceId: kL }), G({ loggedOut: H(!0) });
var xR = G({
	id: dR,
	name: dR,
	description: fR,
	reasoningEffort: B(J(LL))
});
G({
	instanceId: kL,
	ready: H(!0),
	icon: J(uR),
	agentVersion: B(dR),
	authMethods: K(pR).check(X(32)),
	models: K(xR).check(X(256)),
	currentModelId: J(dR),
	configOptions: K(LL).check(X(16)),
	modelOptionIds: B(K(dR).check(X(16))),
	sessionManagement: G({
		canList: W,
		canLoad: W,
		canResume: W,
		canLogout: W,
		canDelete: W,
		canConfigureProviders: W
	}).pipe(Y(z({
		canList: !1,
		canLoad: !1,
		canResume: !1,
		canLogout: !1,
		canDelete: !1,
		canConfigureProviders: !1
	})))
});
var SR = q([
	"agent_not_configured",
	"agent_not_found",
	"archive_invalid",
	"authentication_failed",
	"checksum_mismatch",
	"download_failed",
	"install_failed",
	"instance_not_found",
	"logout_unsupported",
	"logout_failed",
	"probe_failed",
	"project_not_found",
	"registry_unavailable",
	"runner_unavailable",
	"session_import_failed",
	"session_delete_unsupported",
	"session_delete_failed",
	"session_list_unsupported",
	"session_resume_unsupported",
	"providers_unsupported",
	"providers_list_failed",
	"provider_configuration_failed",
	"unsupported_distribution",
	"unsupported_platform"
]);
AI()("AcpRegistryOperationError", {
	reason: SR,
	message: U,
	authMethods: B(K(pR).check(X(32))),
	authAction: B(mR),
	cause: B(uI())
});
// ../../node_modules/.pnpm/effect@4.1.5_patch_hash=14a7acd734809d8dddbf2c19c4ec01fdd2ffae60a612de42b5ed29860216052a/node_modules/effect/dist/Fiber.js
var CR = kC, wR = AC, TR = bC, ER = ZT, DR = oE, OR = "~effect/MutableRef", kR = {
	[OR]: OR,
	...ay,
	toJSON() {
		return {
			_id: "MutableRef",
			current: Vv(this.current)
		};
	}
}, AR = (e) => {
	let t = Object.create(kR);
	return t.current = e, t;
}, jR = /*#__PURE__*/ R(2, (e, t) => (e.current = t, e)), MR = /*#__PURE__*/ Symbol.for("effect/MutableList/Empty"), NR = () => ({
	head: void 0,
	tail: void 0,
	length: 0
}), PR = (e) => {
	let t = e.head;
	t.offset >= 1024 && t === e.tail && t.mutable && (t.array.length - t.offset) * 8 <= t.offset && (e.head = e.tail = {
		array: t.array.slice(t.offset),
		mutable: !0,
		offset: 0,
		next: void 0
	});
}, FR = () => ({
	array: [],
	mutable: !0,
	offset: 0,
	next: void 0
}), IR = (e, t) => {
	e.tail ? e.tail.mutable || (e.tail.next = FR(), e.tail = e.tail.next) : e.head = e.tail = FR(), e.tail.array.push(t), e.length++;
}, LR = (e) => {
	e.head = e.tail = void 0, e.length = 0;
}, RR = (e, t) => {
	if (t = dS(t), t <= 0 || !e.head) return [];
	if (t = Math.min(t, e.length), t === e.length && e.head?.offset === 0 && !e.head.next) {
		let t = e.head.array;
		return LR(e), t;
	}
	let n = Array(t), r = 0, i = e.head;
	for (; i;) {
		for (; i.offset < i.array.length;) if (n[r++] = i.array[i.offset], i.mutable && (i.array[i.offset] = void 0), i.offset++, r === t) return e.head = i.offset === i.array.length && i.next ? i.next : i, e.length -= t, e.length === 0 ? LR(e) : PR(e), n;
		i = i.next;
	}
	return LR(e), n;
}, zR = (e, t) => {
	if (t = dS(t), t <= 0 || !e.head) return;
	if (t = Math.min(t, e.length), t === e.length && e.head?.offset === 0 && !e.head.next) {
		LR(e);
		return;
	}
	let n = 0, r = e.head;
	for (; r;) {
		let i = r.array.length - r.offset;
		if (n + i > t) {
			r.offset += t - n, e.head = r, e.length -= t, PR(e);
			return;
		}
		n += i, r = r.next;
	}
	LR(e);
}, BR = (e) => RR(e, e.length), VR = (e) => {
	if (!e.head) return MR;
	let t = e.head.array[e.head.offset];
	return e.head.mutable && (e.head.array[e.head.offset] = void 0), e.head.offset++, e.length--, e.head.offset === e.head.array.length ? e.head.next ? e.head = e.head.next : LR(e) : PR(e), t;
}, HR = (e, t) => {
	let n = [], r = e.head, i = 0;
	for (; r;) {
		for (let e = r.offset; e < r.array.length; e++) t(r.array[e], i++) && n.push(r.array[e]);
		r = r.next;
	}
	n.length === 0 ? LR(e) : (e.head = e.tail = {
		array: n,
		mutable: !0,
		offset: 0,
		next: void 0
	}, e.length = n.length);
}, UR = (e, t) => HR(e, (e) => e !== t), WR = "~effect/PubSub/Subscription", GR = /*#__PURE__*/ R(2, (e, t) => e.shutdownFlag.current || Mb(e.ended.current) ? !1 : e.pubsub.publish(t) ? (e.strategy.completeSubscribersUnsafe(e.pubsub, e.subscribers), !0) : !1), KR = (e) => ak(XO((t) => {
	let n = px(t, WE), r = YE(e.scope), i = XR(e.pubsub, e.subscribers, e.strategy, e.ended);
	return JE(r, qR(i)).pipe(zO(qE(n, (e) => XE(r, e))), UO(i));
})), qR = (e) => ak(IO((t) => (jR(e.shutdownFlag, !0), xO(BR(e.pollers), (e) => HE(e, t.id), {
	discard: !0,
	concurrency: "unbounded"
}).pipe(BO(() => DO(() => {
	e.subscribers.delete(e.subscription), e.subscription.unsubscribe(), e.replayWindow.close(), e.strategy.onPubSubEmptySpaceUnsafe(e.pubsub, e.subscribers);
})), qO(e.shutdownHook.open), WO)))), JR = (e) => EO(function t(n) {
	if (e.shutdownFlag.current) return rk;
	let r = e.pollers.length === 0 ? e.subscription.pollUpTo(Infinity) : [];
	return n && (r = n.concat(r)), e.strategy.onPubSubEmptySpaceUnsafe(e.pubsub, e.subscribers), e.replayWindow.remaining > 0 ? z(e.replayWindow.takeAll().concat(r)) : yS(r) ? z(r) : LO(YR(e), (e) => t([e]));
}), YR = (e) => kO((t) => {
	if (e.shutdownFlag.current) return t(rk);
	if (Mb(e.ended.current)) {
		let n = e.pollers.length === 0 ? e.subscription.poll() : MR;
		return n === MR ? t(z(e.ended.current.value)) : (e.strategy.onPubSubEmptySpaceUnsafe(e.pubsub, e.subscribers), t(z(n)));
	}
	let n = RE(), r = e.subscribers.get(e.subscription);
	return r || (r = /* @__PURE__ */ new Set(), e.subscribers.set(e.subscription, r)), r.add(e.pollers), IR(e.pollers, n), e.strategy.completePollersUnsafe(e.pubsub, e.subscribers, e.subscription, e.pollers), n.effect ? t(n.effect) : (n.resumes = [t], DO(() => UR(e.pollers, n)));
}), XR = (e, t, n, r) => new ZR(e, t, e.subscribe(), NR(), DR(!1), AR(!1), n, e.replayWindow(), r), ZR = class {
	[WR] = { _A: a_ };
	pubsub;
	subscribers;
	subscription;
	pollers;
	shutdownHook;
	shutdownFlag;
	strategy;
	replayWindow;
	ended;
	constructor(e, t, n, r, i, a, o, s, c) {
		this.pubsub = e, this.subscribers = t, this.subscription = n, this.pollers = r, this.shutdownHook = i, this.shutdownFlag = a, this.strategy = o, this.replayWindow = s, this.ended = c;
	}
	pipe() {
		return n_(this, arguments);
	}
}, QR = "~effect/Queue", $R = "~effect/Queue/Enqueue", ez = "~effect/Queue/Dequeue", tz = {
	_A: a_,
	_E: a_
}, nz = {
	[QR]: tz,
	[$R]: tz,
	[ez]: tz,
	...ay,
	toJSON() {
		return {
			_id: "effect/Queue",
			state: this.state._tag,
			size: hz(this)
		};
	}
}, rz = (e) => zy((t) => {
	let n = Object.create(nz);
	return n.dispatcher = t.currentDispatcher, n.capacity = e?.capacity ?? Infinity, n.strategy = e?.strategy ?? "suspend", n.messages = NR(), n.scheduleRunning = !1, n.state = {
		_tag: "Open",
		takers: /* @__PURE__ */ new Set(),
		offers: /* @__PURE__ */ new Set(),
		awaiters: /* @__PURE__ */ new Set()
	}, PC(n);
}), iz = (e) => rz({ capacity: e }), az = /*#__PURE__*/ R(2, (e, t) => RC(() => oz(e, t) ? _z : e.state._tag === "Open" && e.strategy === "suspend" ? Ez(e, t) : gz)), oz = (e, t) => e.state._tag === "Open" ? e.messages.length >= e.capacity ? e.capacity <= 0 && e.state.takers.size > (e.strategy === "sliding" ? 0 : e.messages.length) ? (IR(e.messages, t), e.strategy === "sliding" && zR(e.messages, e.messages.length - e.state.takers.size), bz(e), !0) : e.strategy === "sliding" && (e.capacity > 0 && (VR(e.messages), IR(e.messages, t)), !0) : (IR(e.messages, t), xz(e), !0) : !1, sz = /*#__PURE__*/ R(2, (e, t) => LC(() => cz(e, t))), cz = (e, t) => {
	if (e.state._tag !== "Open") return !1;
	let n = Mw(Iy(t), vz);
	return e.state.offers.size === 0 && e.messages.length === 0 ? (jz(e, n), !0) : (e.state = {
		...e.state,
		_tag: "Closing",
		exit: n
	}, xz(e), !0);
}, lz = (e) => LC(() => uz(e)), uz = (e) => {
	if (e.state._tag === "Done") return !1;
	LR(e.messages);
	let t = e.state.offers;
	jz(e, e.state._tag === "Open" ? yz : e.state.exit);
	for (let e of t) Oz(e);
	return !0;
}, dz = (e) => fz(e, 1, Infinity), fz = /*#__PURE__*/ R(3, (e, t, n) => (t = dS(t), n = dS(n), Cz(() => Sz(e, t, n) ?? hw(Tz(e, () => wz(e, t)), fz(e, t, n))))), pz = (e) => Cz(() => mz(e) ?? hw(Tz(e, () => wz(e, 1)), pz(e))), mz = (e) => {
	if (e.state._tag === "Done") return e.state.exit;
	if (e.messages.length > 0) {
		let t = VR(e.messages);
		return Az(e), Ny(t);
	}
	if (e.capacity <= 0 && e.state.offers.size > 0) {
		let t = kz(e.state.offers);
		return Az(e), Ny(t);
	}
}, hz = (e) => e.state._tag === "Done" ? 0 : e.messages.length, gz = /*#__PURE__*/ Ny(!1), _z = /*#__PURE__*/ Ny(!0), vz = /*#__PURE__*/ Ly(/*#__PURE__*/ Jy()), yz = /*#__PURE__*/ Ew(), bz = (e) => {
	if (e.state._tag !== "Done" && e.state.takers.size !== 0) {
		for (let t of e.state.takers) if (t.ready() && (e.state.takers.delete(t), t.resume(kw), e.messages.length === 0)) break;
	}
}, xz = (e) => {
	e.scheduleRunning || e.state._tag === "Done" || e.state.takers.size === 0 || (e.scheduleRunning = !0, e.dispatcher.scheduleTask(() => {
		e.scheduleRunning = !1, bz(e);
	}, 0));
}, Sz = (e, t, n) => {
	if (e.state._tag === "Done") return e.state.exit;
	if (n <= 0 || t <= 0) return Ny([]);
	if (!wz(e, t)) return;
	let r = e.messages.length > 0 ? RR(e.messages, n) : [kz(e.state.offers)];
	return Az(e), Ny(r);
}, Cz = /*#__PURE__*/ jy({
	op: "QueueTake",
	[ey](e) {
		let t = this[$v]();
		return cy(t) ? t[ey](e) : t;
	}
}), wz = (e, t) => e.messages.length >= (e.state._tag === "Closing" ? 1 : Math.min(t, e.capacity || 1)) || e.capacity <= 0 && e.state._tag !== "Done" && e.state.offers.size > 0, Tz = (e, t) => JC((n) => {
	if (e.state._tag === "Done") return n(e.state.exit);
	if (t()) return n(kw);
	let r = {
		ready: t,
		resume: n
	};
	return e.state.takers.add(r), LC(() => {
		e.state._tag !== "Done" && e.state.takers.delete(r);
	});
}), Ez = (e, t) => JC((n) => oz(e, t) ? n(_z) : Dz(e, {
	_tag: "Single",
	message: t,
	resume: n
})), Dz = (e, t) => {
	if (e.state._tag !== "Open") return Oz(t);
	let n = e.state.offers;
	return n.add(t), LC(() => {
		e.state._tag !== "Done" && (n.delete(t), e.state._tag === "Closing" && n.size === 0 && e.messages.length === 0 && jz(e, e.state.exit));
	});
}, Oz = (e) => e._tag === "Single" ? e.resume(gz) : e.resume(Ny(e.remaining.slice(e.offset))), kz = (e) => {
	let t = e.values().next().value;
	if (t._tag === "Single") return e.delete(t), t.resume(_z), t.message;
	let n = t.remaining[t.offset++];
	return t.offset === t.remaining.length && (e.delete(t), t.resume(Ny([]))), n;
}, Az = (e) => {
	if (e.state._tag === "Done") return oO(e.state.exit.cause);
	if (e.state.offers.size === 0) return e.state._tag === "Closing" && e.messages.length === 0 && (jz(e, e.state.exit, !0), oO(e.state.exit.cause));
	for (let t of e.state.offers) {
		let n = e.capacity - e.messages.length;
		if (n <= 0) break;
		if (t._tag === "Single") IR(e.messages, t.message), e.state.offers.delete(t), t.resume(_z);
		else {
			for (; t.offset < t.remaining.length; t.offset++) {
				if (n === 0) return !1;
				IR(e.messages, t.remaining[t.offset]), n--;
			}
			e.state.offers.delete(t), t.resume(Ny([]));
		}
		let r = e.state;
		if (r._tag === "Done") return oO(r.exit.cause);
	}
	return !1;
}, jz = (e, t, n = !1) => {
	if (e.state._tag === "Done") return;
	let r = e.state;
	if (e.state = {
		_tag: "Done",
		exit: t
	}, r.takers.size === 0 && r.awaiters.size === 0) return;
	let i = () => {
		for (let e of r.takers) e.resume(t);
		r.takers.clear();
		for (let e of r.awaiters) e(t);
		r.awaiters.clear();
	};
	n ? e.dispatcher.scheduleTask(i, 0) : i();
}, Mz = (e) => new Fz(e), Nz = (e) => {
	if (!(e.free < e.waiterPermitsLowerBound)) {
		for (let t of e.waiters) if (t.permits <= e.free) return t;
	}
}, Pz = (e, t, n, r = a_) => zy((i) => {
	if (e.free >= t && Nz(e) === void 0) return e.taken += t, n();
	let a = {
		permits: t,
		resume: void 0
	}, o = () => {
		e.waiters.delete(a) && (e.waiters.size === 0 && (e.waiterPermitsLowerBound = Infinity), e.releaseUnsafe(i, 0));
	};
	e.waiters.add(a), t < e.waiterPermitsLowerBound && (e.waiterPermitsLowerBound = t), CT(i, o);
	let s = vw(r(JC((t) => {
		Nz(e) === a ? t(WC) : a.resume = t;
	})), () => Nz(e) === a ? (e.taken += t, o(), n()) : s);
	return s;
}), Fz = class {
	waiters = /*#__PURE__*/ new Set();
	waiterPermitsLowerBound = Infinity;
	taken = 0;
	permits;
	constructor(e) {
		this.permits = e;
	}
	get free() {
		return this.permits - this.taken;
	}
	take(e) {
		return Pz(this, e, () => PC(e));
	}
	takeScoped(e) {
		return LT((t) => vw(vT, (n) => Pz(this, e, () => fT(n, this.release(e)), t)));
	}
	takeIfAvailable(e) {
		return RC(() => this.free < e ? PC(!1) : (this.taken += e, PC(!0)));
	}
	releaseUnsafe(e, t) {
		return this.taken -= t, this.waiters.size > 0 && e.currentDispatcher.scheduleTask(() => {
			let e = this.free, t = [];
			for (let n of this.waiters) {
				if (e < this.waiterPermitsLowerBound) break;
				n.permits > e || (e -= n.permits, t.push(n));
			}
			for (let e of t) {
				if (!this.waiters.has(e)) continue;
				let t = e.resume;
				e.resume = void 0, t?.(WC);
			}
		}, 0), this.free;
	}
	resize(e) {
		return zy((t) => (this.permits = e, this.free < 0 || this.releaseUnsafe(t, 0), WC));
	}
	release(e) {
		return zy((t) => PC(this.releaseUnsafe(t, e)));
	}
	get releaseAll() {
		return zy((e) => PC(this.releaseUnsafe(e, this.taken)));
	}
	withPermits(e) {
		return (t) => LT((n) => Pz(this, e, () => ST(n(t), () => {
			this.releaseUnsafe(bC(), e);
		}, !0), n));
	}
	withPermit = /*#__PURE__*/ this.withPermits(1);
	withPermitsIfAvailable(e) {
		return (t) => LT((n) => this.free < e ? VC : (this.taken += e, ST(n(mw(t)), () => {
			this.releaseUnsafe(bC(), e);
		}, !0)));
	}
}, Iz = "~effect/Channel", Lz = (e) => R_(e, Iz), Rz = {
	[Iz]: {
		_Env: a_,
		_InErr: a_,
		_InElem: a_,
		_OutErr: a_,
		_OutElem: a_
	},
	pipe() {
		return n_(this, arguments);
	}
}, zz = (e) => {
	let t = Object.create(Rz);
	return t.transform = (t, n) => GO(e(t, n), (e) => z(NO(e))), t;
}, Bz = (e, t) => zz((n, r) => LO(Uz(e)(n, r), (e) => t(e, r))), Vz = (e) => zz((t, n) => e), Hz = (e) => zz(mk(function* (t, n) {
	let r = YE(n), i = (e) => XE(r, uO(e));
	return tk(yield* tk(e(t, n, r), i), i);
})), Uz = (e) => e.transform, Wz = (e, t, n) => rz({
	capacity: n?.bufferSize,
	strategy: n?.strategy
}).pipe(BO((t) => JE(e, lz(t))), BO((n) => KE(t(n), e).pipe(GO((e) => sz(n, e)), sk(e, { startImmediately: !0 })))), Gz = (e, t) => zz((n, r) => HO(Wz(r, e, t), dz)), Kz = /*#__PURE__*/ Vz(/*#__PURE__*/ z(/*#__PURE__*/ ED())), qz = (e) => Vz(z(dz(e))), Jz = (e) => Vz(z(ik(JR(e), () => ED()))), Yz = (e) => rB(HO(KR(e), Jz)), Xz = /*#__PURE__*/ R(2, (e, t) => Bz(e, (e) => DO(() => {
	let n = 0;
	return HO(e, (e) => t(e, n++));
}))), Zz = (e) => e === void 0 || e !== "unbounded" && e <= 1, Qz = /*#__PURE__*/ R((e) => Lz(e[0]), (e, t, n) => Zz(n?.concurrency) ? $z(e, t) : eB(e, t, n)), $z = (e, t) => zz((n, r) => {
	let i = 0;
	return HO(Uz(e)(n, r), LO((e) => t(e, i++)));
}), eB = (e, t, n) => Hz(mk(function* (r, i, a) {
	let o = 0, s = yield* Uz(e)(r, i), c = n.concurrency === "unbounded" ? 2 ** 53 - 1 : Math.min(n.concurrency, 2 ** 53 - 1), l = yield* iz(0);
	yield* JE(a, lz(l));
	let u = lk(yield* YO()), d = ER(a);
	if (n.unordered) {
		let e = Mz(c), n = o_(e.release(1)), r = JO({
			onFailure: (e) => LO(sz(l, e), n),
			onSuccess: (e) => LO(az(l, e), n)
		});
		yield* e.take(1).pipe(LO(() => s), LO((e) => {
			let n = o++;
			return d(u(r(EO(() => t(e, n))))), OO;
		}), ok({ disableYield: !0 }), GO((t) => e.withPermits(c - 1)(sz(l, t))), sk(a));
	} else {
		let e = yield* iz(c - 2);
		yield* JE(a, lz(e)), yield* pz(e).pipe(RO, LO((e) => az(l, e)), ok({ disableYield: !0 }), GO((e) => sz(l, e)), sk(a));
		let n, r = (e) => {
			e._tag !== "Success" && (n = e.cause, cz(l, e.cause));
		};
		yield* s.pipe(LO((i) => {
			if (n) return NO(n);
			let a = o++, s = u(EO(() => t(i, a)));
			return d(s), s.addObserver(r), az(e, CR(s));
		}), ok({ disableYield: !0 }), GO((t) => az(e, ME(t)).pipe(zO(sz(e, t)))), sk(a));
	}
	return pz(l);
})), tB = (e) => Bz(e, (e) => {
	let t, n = 0;
	return z(EO(function r() {
		if (t === void 0) return LO(e, (e) => {
			switch (e.length) {
				case 0: return r();
				case 1: return z(e[0]);
				default: return t = e, z(e[n++]);
			}
		});
		let i = t[n++];
		return n >= t.length && (t = void 0, n = 0), z(i);
	}));
}), nB = /*#__PURE__*/ R(2, (e, t) => Bz(e, (e) => z(LO(e, function n(r) {
	let i = [];
	for (let e = 0; e < r.length; e++) t(r[e]) && i.push(r[e]);
	return bS(i) ? z(i) : LO(e, n);
})))), rB = (e) => zz((t, n) => {
	let r;
	return z(EO(() => r || e.pipe(KE(n), LO((e) => Uz(e)(t, n)), LO((e) => r = e))));
}), iB = /*#__PURE__*/ R(2, (e, t) => Bz(e, (e) => z(aO(e, (e) => LO(t, () => ED(e)))))), aB = (e, t, n) => EO(() => {
	let r = GE();
	return aO(LO(Uz(e)(ED(), r), t), n || z).pipe(nk((e) => XE(r, e)));
}), oB = /*#__PURE__*/ R(2, (e, t) => aB(e, (e) => ok(LO(e, t), { disableYield: !0 }))), sB = /*#__PURE__*/ mk(function* (e) {
	let t = Mz(1), n = yield* YO(), r = px(n, WE);
	return (yield* Uz(e)(ED(), r)).pipe(ZO(n), t.withPermits(1));
}, /*#__PURE__*/ GO((e) => z(NO(e)))), cB = (e, t) => Uz(e)(ED(), t), lB = "~effect/Stream", uB = {
	_R: a_,
	_E: a_,
	_A: a_
}, dB = function(e) {
	this.channel = e;
};
dB.prototype = {
	[lB]: uB,
	pipe() {
		return n_(this, arguments);
	}
};
var fB = (e) => new dB(e), pB = "~effect/Stream", mB = (e) => R_(e, pB), hB = fB, gB = (e) => e.channel, _B = (e, t) => hB(Gz(e, t)), vB = /*#__PURE__*/ hB(Kz), yB = (e) => hB(qz(e)), bB = (e) => hB(Yz(e)), xB = (e) => hB(rB(HO(e, gB))), SB = /*#__PURE__*/ R((e) => mB(e[0]), (e, t, n) => e.channel.pipe(tB, Qz(t, n), Xz(CS), hB)), CB = /*#__PURE__*/ R(2, (e, t) => hB(nB(gB(e), t))), wB = /*#__PURE__*/ R(2, (e, t) => hB(iB(e.channel, t))), TB = /*#__PURE__*/ R(2, (e, t) => oB(e.channel, t)), EB = (e) => sB(e.channel);
globalThis.Buffer, { ...Uv }, { ...ay }, q([
	"untrusted",
	"on-failure",
	"on-request",
	"never"
]), q([
	"read-only",
	"workspace-write",
	"danger-full-access"
]);
var DB = q([
	"approval-required",
	"auto-accept-edits",
	"auto",
	"full-access"
]), OB = "full-access";
q(["default", "plan"]), q([
	"command",
	"file-read",
	"file-change",
	"mcp-elicitation",
	"permission"
]);
var kB = q([
	"accept",
	"acceptForSession",
	"acceptAlways",
	"decline",
	"cancel"
]);
q(["ask_rule", "provider_check"]), G({
	decision: kB,
	label: Z,
	warning: V(Z)
});
var AB = vF(U, fF), jB = vF(U, K(SF([mL, gL])).pipe(TF(X(100))));
G({
	requestId: Z,
	questionTextById: V(vF(U, U)),
	answers: AB,
	attachmentsByQuestionId: jB
});
// ../contracts/src/vcs.ts
var MB = q([
	"git",
	"jj",
	"unknown"
]), NB = G({
	source: q([
		"live-local",
		"cached-local",
		"cached-remote",
		"explicit-remote"
	]),
	observedAt: gI,
	expiresAt: bI(gI)
});
G({
	kind: MB,
	supportsWorktrees: W,
	supportsBookmarks: W,
	supportsAtomicSnapshot: W,
	supportsPushDefaultRemote: W,
	ignoreClassifier: q(["native", "git-compatible-fallback"])
}), G({
	kind: MB,
	rootPath: Z,
	metadataPath: J(Z),
	freshness: NB
}), G({
	paths: K(Z),
	truncated: W,
	freshness: NB
}), G({
	remotes: K(G({
		name: Z,
		url: Z,
		pushUrl: bI(Z),
		isPrimary: W
	})),
	freshness: NB
});
var PB = q([
	"authentication",
	"not-found",
	"rate-limited",
	"command-failed"
]), FB = class e extends AI()("VcsProcessSpawnError", {
	operation: U,
	command: U,
	cwd: U,
	argumentCount: V(zI),
	cause: uI()
}) {
	get message() {
		return `VCS process failed to spawn in ${this.operation}: ${this.command} (${this.cwd})`;
	}
	static fromProcessSpawnError(t, n) {
		return new e({
			...t,
			cause: n.cause
		});
	}
}, IB = class e extends AI()("VcsProcessExitError", {
	operation: U,
	command: U,
	cwd: U,
	argumentCount: V(zI),
	exitCode: hF,
	detail: U,
	failureKind: V(PB),
	retryable: V(W),
	stderrLength: V(zI),
	stderrTruncated: V(W)
}) {
	get message() {
		return `VCS process failed in ${this.operation}: ${this.command} (${this.cwd}) exited with ${this.exitCode} - ${this.detail}`;
	}
	static fromProcessExit(t, n, r, i) {
		let a = r === "authentication" ? "Authentication failed." : r === "rate-limited" ? "API rate limit exceeded." : r === "not-found" ? i?.notFoundDetail ?? "VCS resource not found." : "Process exited with a non-zero status.";
		return new e({
			...t,
			exitCode: n.exitCode,
			detail: a,
			failureKind: r,
			...i?.retryable === !0 ? { retryable: !0 } : {},
			stderrLength: n.stderr.length,
			stderrTruncated: n.stderrTruncated
		});
	}
}, LB = class e extends AI()("VcsProcessTimeoutError", {
	operation: U,
	command: U,
	cwd: U,
	argumentCount: V(zI),
	timeoutMs: hF
}) {
	get message() {
		return `VCS process timed out in ${this.operation}: ${this.command} (${this.cwd}) after ${this.timeoutMs}ms`;
	}
	static fromProcessTimeoutError(t, n) {
		return new e({
			...t,
			timeoutMs: n.timeoutMs
		});
	}
}, RB = {
	operation: U,
	command: U,
	cwd: U,
	argumentCount: V(zI)
}, zB = class extends AI()("VcsProcessStdinWriteError", {
	...RB,
	stdinBytes: zI,
	cause: uI()
}) {
	get message() {
		return `VCS process failed to write ${this.stdinBytes} bytes to stdin in ${this.operation}: ${this.command} (${this.cwd})`;
	}
}, BB = class extends AI()("VcsProcessOutputReadError", {
	...RB,
	stream: q([
		"stdout",
		"stderr",
		"exitCode"
	]),
	cause: uI()
}) {
	get message() {
		return `VCS process failed to read ${this.stream} in ${this.operation}: ${this.command} (${this.cwd})`;
	}
}, VB = class extends AI()("VcsProcessOutputLimitError", {
	...RB,
	stream: q(["stdout", "stderr"]),
	maxBytes: zI,
	observedBytes: zI
}) {
	get message() {
		return `VCS process ${this.stream} produced ${this.observedBytes} bytes in ${this.operation}: ${this.command} (${this.cwd}), exceeding the ${this.maxBytes} byte limit`;
	}
}, HB = class extends AI()("VcsProcessMissingExitCodeError", RB) {
	get message() {
		return `VCS process completed without an exit code in ${this.operation}: ${this.command} (${this.cwd})`;
	}
}, UB = class extends AI()("VcsRepositoryDetectionError", {
	operation: U,
	cwd: U,
	detail: U,
	cause: V(uI())
}) {
	get message() {
		return `VCS repository detection failed in ${this.operation}: ${this.cwd} - ${this.detail}`;
	}
}, WB = class extends AI()("VcsUnsupportedOperationError", {
	operation: U,
	kind: MB,
	detail: U
}) {
	get message() {
		return `VCS operation is unsupported for ${this.kind} in ${this.operation}: ${this.detail}`;
	}
};
SF([
	class extends AI()("VcsCheckpointStorageError", {
		operation: U,
		cwd: U,
		stage: q(["isolate", "publish"]),
		cause: uI()
	}) {
		get message() {
			return `Could not ${this.stage} checkpoint objects.`;
		}
	},
	FB,
	IB,
	LB,
	zB,
	BB,
	VB,
	HB,
	UB,
	WB
]);
// ../contracts/src/sourceControl.ts
var GB = Z.check(X(64), BF(/^[a-z][a-z0-9-]*$/)).pipe(EF("SourceControlProviderKind"));
G({
	kind: GB,
	name: Z,
	baseUrl: U
});
var KB = q([
	"open",
	"closed",
	"merged"
]);
G({
	provider: GB,
	number: BI,
	title: Z,
	url: U,
	baseRefName: RI,
	headRefName: RI,
	headSha: V(Z),
	state: KB,
	isDraft: V(W),
	closedAt: V(J(U)),
	mergedAt: V(J(U)),
	updatedAt: bI(gI),
	isCrossRepository: V(W),
	headRepositoryNameWithOwner: V(J(Z)),
	headRepositoryOwnerLogin: V(J(Z))
}), G({
	nameWithOwner: Z,
	url: Z,
	sshUrl: Z
});
var qB = q(["private", "public"]), JB = q([
	"auto",
	"ssh",
	"https"
]), YB = G({
	provider: GB,
	nameWithOwner: Z,
	url: Z,
	sshUrl: Z
});
G({
	provider: GB,
	repository: Z,
	cwd: V(Z)
}), G({
	provider: V(GB),
	repository: V(Z),
	remoteUrl: V(Z),
	destinationPath: Z,
	protocol: V(JB)
}), G({
	cwd: Z,
	remoteUrl: Z,
	repository: J(YB)
}), G({
	cwd: Z,
	provider: GB,
	repository: Z,
	visibility: qB,
	remoteName: V(Z),
	protocol: V(JB)
}), G({
	repository: YB,
	remoteName: Z,
	remoteUrl: Z,
	branch: RI,
	status: q(["pushed", "remote_added"])
});
var XB = q(["available", "missing"]), ZB = G({
	status: q([
		"authenticated",
		"unauthenticated",
		"unknown"
	]),
	account: bI(Z),
	host: bI(Z),
	detail: bI(Z),
	accounts: B(K(G({
		host: Z,
		account: Z,
		active: W,
		authenticated: W,
		error: B(Z),
		environmentVariable: B(Z)
	})))
}), QB = {
	label: Z,
	executable: V(Z),
	status: XB,
	version: bI(Z),
	installHint: Z,
	detail: bI(Z)
}, $B = G({
	kind: MB,
	implemented: W,
	...QB
}), eV = G({
	kind: GB,
	...QB,
	auth: ZB,
	appSignIn: B(W)
});
G({
	versionControlSystems: K($B),
	sourceControlProviders: K(eV)
}), AI()("SourceControlProviderError", {
	provider: GB,
	operation: U,
	cwd: U,
	command: V(U),
	repository: V(U),
	reference: V(U),
	detail: U,
	cause: V(uI())
}), G({
	provider: GB,
	host: Z
}), G({
	userCode: Z,
	verificationUri: Z,
	expiresAt: hF
}), G({ account: Z });
var tV = q([
	"unsupported",
	"not-started",
	"cancelled",
	"denied",
	"expired",
	"failed"
]);
G({
	provider: GB,
	host: Z,
	repository: Z
}), G({ status: q([
	"covered",
	"not-covered",
	"signed-out"
]) }), G({
	provider: GB,
	host: Z,
	repository: Z
}), AI()("SourceControlSignInError", {
	provider: GB,
	host: U,
	reason: tV,
	detail: U,
	cause: V(uI())
}), AI()("SourceControlRepositoryError", {
	provider: GB,
	operation: U,
	detail: U,
	cause: V(uI())
});
// ../contracts/src/environment.ts
var nV = q([
	"darwin",
	"linux",
	"windows",
	"unknown"
]), rV = q([
	"arm64",
	"x64",
	"other"
]), iV = q([
	"server",
	"cloud",
	"linux",
	"desktop",
	"laptop",
	"mac-mini",
	"mac-studio"
]);
tF(iV);
var aV = G({
	os: nV,
	arch: rV,
	machine: HI(iV)
}), oV = q(["local", "worktree"]), sV = q([
	"recursive",
	"top-level",
	"none"
]);
q([
	"boot-service",
	"respawn",
	"desktop-app"
]);
var cV = U.check(iI()), lV = SF([
	G({ kind: q([
		"npx",
		"pnpm-dlx",
		"bunx"
	]) }),
	G({
		kind: H("npm-global"),
		prefix: Z
	}),
	G({
		kind: H("t3-launcher"),
		launcher: cV,
		baseDir: cV
	})
]), uV = q([
	"boot-service",
	"respawn",
	"desktop-managed"
]), dV = G({
	repositoryIdentity: W.pipe(Y(z(!1))),
	connectionProbe: B(W),
	accessTokenRenewal: B(W),
	attachmentUploads: B(W),
	questionAttachments: B(W),
	fileAttachments: B(G({ maxUploadBytes: tI.check(XF(1)) })),
	pullRequests: B(W),
	pullRequestChecks: B(W),
	issues: B(W),
	sideChats: B(W),
	workStarters: B(W),
	binaryFileWrites: B(W),
	vcsBranchStatus: B(W),
	inlineMessageContext: B(W),
	requiredWorktreeBootstrap: B(W),
	threadSettlement: B(W),
	threadAutoSettlement: B(W),
	storageCleanup: B(W),
	storageCleanupRun: B(W),
	databaseStorage: B(W),
	otlpEndpointCheck: B(W),
	secretSourceCheck: B(W),
	projectWorktreeCleanup: B(W),
	settledWorktreeCleanup: B(W),
	worktreesDirectory: B(W),
	fastWorktreeCheckout: B(W),
	threadAutoSettlementScope: B(W),
	threadRestartContinuation: B(W),
	projectSettingsOverrides: B(W),
	projectProviderInstanceOverrides: B(W),
	threadSnooze: B(W),
	threadForceStop: B(W),
	environmentThemes: B(W),
	usageLimitSources: B(W),
	providerWorkspaceSnapshotsOnDemand: B(W),
	modelCatalogRefresh: B(W),
	usagePriceOverrides: B(W),
	usageModelAliases: B(W),
	threadPinning: B(W),
	threadPinReorder: B(W),
	threadActiveReorder: B(W),
	threadAutoSettleOptOut: B(W),
	threadProjectFromScratch: B(W),
	threadTitleRegeneration: B(W),
	threadVisitedTracking: B(W),
	threadPullRequestLinking: B(W),
	serverResolvedCommandContext: B(W),
	threadStop: B(W),
	localServerStop: B(W),
	previewTunnelSetting: B(W),
	threadPullRequests: B(W),
	threadPullRequestWatch: B(W),
	pullRequestStackActions: B(W),
	serverSelfUpdate: B(uV),
	npmReleaseLookup: B(W),
	serverInstallation: HI(lV),
	serverSelfUpdateProgress: B(W),
	serverUpdateStaging: B(W),
	serverUpdateThreadContinuation: B(W),
	agentActivityPublishing: B(W),
	projectCloneTracking: B(W),
	projectOrganization: B(W),
	ignoredFileListing: B(W),
	ignoredFileSearch: B(W),
	environmentIcon: B(W),
	desktopAppUpdate: B(W),
	desktopAppChannelSwitch: B(W),
	commandOutputStreaming: B(W),
	serverBrowser: B(W),
	peerLinks: B(W),
	mcpModeLimitHeader: B(W),
	linkFence: B(W),
	linkThreadStream: B(W),
	linkClientPairing: B(W),
	linkPairingForLink: B(W),
	mcpApprovalCodes: B(W),
	peerLinkPairingCodes: B(W),
	mcpHostedApproval: B(W),
	triage: B(W),
	oneTimeSchedules: B(W),
	freshContext: B(W),
	scheduledTaskThreadModes: B(W),
	voiceTranscription: B(W),
	cloudVoiceTranscription: B(W),
	shellThreadFamilies: B(W),
	shellOlderSettled: B(W),
	linkedThreadRefreshes: B(W),
	agentFeedback: B(W),
	issueLinkedThreads: B(W),
	issueTrackerAccounts: B(W)
});
G({
	environmentId: eL,
	label: Z,
	platform: aV,
	serverVersion: Z,
	orchestrationProtocolVersion: B(tI),
	databaseMigration: B(tI),
	capabilities: dV
});
var fV = G({
	source: H("git-remote"),
	remoteName: Z,
	remoteUrl: Z
}), pV = G({
	canonicalKey: Z,
	remoteUrl: B(Z),
	displayName: B(Z)
}), mV = G({
	canonicalKey: Z,
	locator: fV,
	webUrl: B(Z),
	rootPath: B(Z),
	displayName: B(Z),
	provider: B(GB),
	owner: B(Z),
	name: B(Z),
	origin: B(pV)
});
G({
	environmentId: eL,
	projectId: $I
}), G({
	environmentId: eL,
	threadId: QI
}), Z.check(X(4096), BF(/^(?![a-z][a-z\d+.-]*:\/\/)[!-~]+$/i));
var hV = q([
	"openai",
	"xai",
	"openrouter"
]);
G({
	openai: W,
	xai: W,
	openrouter: B(W)
});
var gV = U.check(nI(3), X(160), BF(/^(?!openrouter\/)[a-z\d][a-z\d.-]*\/[a-z\d][a-z\d._-]*$/i));
G({ models: K(G({
	id: gV,
	name: U
})) }), AI()("CloudSpeechError", {
	provider: hV,
	reason: q([
		"missing-key",
		"key-changed",
		"unreadable-key",
		"rejected-key",
		"rate-limit",
		"model-unavailable",
		"unavailable"
	])
}, { httpApiStatus: 422 });
var _V = U.check(nI(1), X(160)), vV = U.check(nI(1), X(50)), yV = K(G({
	term: vV,
	aliases: K(vV).check(X(8))
})).check(X(100), zF((e) => {
	let t = e.flatMap(({ term: e, aliases: t }) => [e, ...t]).map((e) => e.trim().normalize("NFC").toLocaleLowerCase());
	return t.every(Boolean) && new Set(t).size === t.length ? !0 : "Dictionary terms and aliases must be unique and nonempty.";
})), bV = SF([
	H("auto"),
	H("cpu"),
	U.check(BF(/^gpu:.+/), X(500))
]), xV = q([
	"never",
	"immediately",
	"min_2",
	"min_5",
	"min_10",
	"min_15",
	"hour_1"
]), SV = U.check(nI(2), X(16)), CV = G({
	id: U,
	name: U
}), wV = q(["cpu", "accelerated"]), TV = q([
	"downloadable",
	"downloading",
	"verifying",
	"installed"
]), EV = G({
	cpu: B(J(VF)),
	accelerated: J(VF)
}), DV = vF(U, G({
	grade: U,
	errorPercent: VF
})), OV = G({
	accuracy: DV,
	secondsPer30s: EV
}), kV = G({
	accuracy: DV,
	secondsPer30s: SF([EV, J(VF)]),
	cpuSecondsPer30s: B(J(VF))
});
G({
	...G({ models: K(G({
		id: _V,
		name: U,
		description: U,
		size: VF,
		languages: K(U),
		accuracy: VF,
		speed: VF,
		benchmark: B(kV.pipe(AF(OV, oj({
			decode: ({ accuracy: e, secondsPer30s: t, cpuSecondsPer30s: n }) => ({
				accuracy: e,
				secondsPer30s: typeof t == "number" || t === null ? {
					accelerated: t,
					...n === void 0 ? {} : { cpu: n }
				} : t
			}),
			encode: ({ accuracy: e, secondsPer30s: t }) => ({
				accuracy: e,
				secondsPer30s: t.accelerated,
				...t.cpu === void 0 ? {} : { cpuSecondsPer30s: t.cpu }
			})
		})))),
		recommended: W,
		supportsStreaming: W,
		supportsLanguageDetection: W,
		supportsTranslation: W,
		active: W,
		state: TV,
		downloaded: B(VF),
		linkedFrom: B(U)
	})) }).fields,
	cancelled: B(W)
}), G({ modelId: _V }), G({ path: Z.check(X(4096)) });
var AV = q([
	"missing-model",
	"ready",
	"transcribing"
]), jV = G({
	supported: H(!0),
	state: AV,
	modelId: _V,
	model: U,
	size: VF,
	supportsStreaming: W,
	supportsBufferedStreaming: B(W),
	supportsModelLinking: B(W),
	supportsTranslation: W,
	languages: B(K(U)),
	supportsLanguageDetection: B(W),
	acceleration: bV,
	benchmarkTier: wV,
	modelUnloadTimeout: xV,
	gpuDevices: K(CV)
}), MV = jV.mapFields((e) => ({
	...e,
	benchmarkTier: B(wV)
}));
SF([G({
	supported: H(!1),
	reason: U
}), MV.pipe(AF(cF(jV), oj({
	decode: (e) => ({
		...e,
		benchmarkTier: e.benchmarkTier ?? (e.acceleration === "cpu" || e.acceleration === "auto" && e.gpuDevices.length === 0 ? "cpu" : "accelerated")
	}),
	encode: (e) => e
})))]), G({ text: U }), G({ acceleration: bV }), G({ timeout: xV });
var NV = G({
	mode: q(["default", "custom"]),
	customInstructions: U.check(X(1e4))
}), PV = U.check(X(50)), FV = G({
	speechLanguage: SV,
	speechTranslateToEnglish: W,
	speechCustomWords: yV,
	speechHints: B(K(vV).check(X(8))),
	speechRemoveFillerWords: W,
	speechCorrectionWord: B(PV),
	speechSilenceFiltering: W.pipe(Y(z(!0)))
});
G({
	options: G({
		speechCustomWords: yV,
		speechPostProcessingPrompt: NV,
		speechCorrectionWord: B(PV)
	}),
	transcript: U.check(X(1e5)),
	draft: G({
		text: U.check(X(1e5)),
		selection: G({
			start: hF,
			end: hF
		})
	})
}), G({ text: U }), SF([G({
	type: H("start"),
	options: FV
}), G({ type: H("finish") })]);
var IV = G({
	committed: U,
	tentative: U
});
SF([
	G({ type: H("ready") }),
	G({
		type: H("update"),
		revision: tI,
		text: J(IV)
	}),
	G({
		type: H("finished"),
		text: U
	}),
	G({
		type: H("error"),
		message: U
	})
]);
// ../contracts/src/modelSelection.ts
var LV = G({
	instanceId: kL,
	model: Z,
	options: B(BL)
}), RV = G({
	provider: V(fF),
	instanceId: V(fF),
	model: fF,
	options: V(fF)
}).pipe(AF(LV, aj({
	decode: (e) => {
		let t = {
			instanceId: e.instanceId === void 0 ? typeof e.provider == "string" ? e.provider : void 0 : e.instanceId,
			model: e.model
		};
		return e.options !== void 0 && e.options !== null && (t.options = e.options), z(t);
	},
	encode: (e) => {
		let t = {
			instanceId: e.instanceId,
			model: e.model
		};
		return e.options !== void 0 && (t.options = e.options), z(t);
	}
}))), zV = q([
	"all",
	"reviewing",
	"authored"
]), BV = q([
	"open",
	"closed",
	"merged"
]), VV = q([
	"all",
	"open",
	"closed",
	"merged"
]), HV = q([
	"approved",
	"changes-requested",
	"review-required"
]), UV = Z.check(X(200)), WV = K(UV).check(X(10)), GV = G({
	draft: V(q(["only", "hide"])),
	review: V(q([
		"approved",
		"changes-requested",
		"review-required",
		"none"
	])),
	checks: V(q(["passing", "failing"])),
	labels: V(K(WV).check(X(10))),
	excludedLabels: V(WV),
	author: V(UV)
}), KV = q([
	"passing",
	"failing",
	"pending"
]), qV = q([
	"mergeable",
	"conflicting",
	"unknown"
]), JV = q([
	"merge",
	"squash",
	"rebase",
	"fast-forward"
]), YV = q([
	"merge",
	"ready",
	"draft",
	"close",
	"reopen",
	"delete-branch",
	"update-branch",
	"enable-auto-merge",
	"disable-auto-merge",
	"revert",
	"approve-workflows"
]), XV = q(["merge", "rebase"]), ZV = q([
	"up-to-date",
	"behind",
	"unknown"
]), QV = G({
	isBot: V(W),
	login: Z,
	name: J(U),
	avatarUrl: J(U)
}), $V = G({
	name: Z,
	color: J(U),
	description: V(J(U))
}), eH = G({
	name: Z,
	status: q([
		"pending",
		"action-required",
		"success",
		"failure",
		"skipped",
		"neutral",
		"cancelled"
	]),
	description: J(U),
	url: J(U),
	required: V(W),
	placeholder: V(W)
}), tH = q([
	"thumbs-up",
	"thumbs-down",
	"laugh",
	"hooray",
	"confused",
	"heart",
	"rocket",
	"eyes"
]), nH = G({
	content: tH,
	count: BI,
	actors: K(Z),
	viewerHasReacted: W
}), rH = G({
	id: Z,
	kind: q([
		"issue-comment",
		"review-comment",
		"review"
	]),
	author: J(QV),
	body: U,
	createdAt: VI,
	editedAt: V(J(VI)),
	url: J(U),
	path: J(U),
	reviewState: J(U),
	reactions: V(K(nH)),
	canEdit: V(W)
}), iH = q(["left", "right"]), aH = q([
	"comment",
	"approve",
	"request-changes"
]), oH = G({
	id: Z,
	author: J(QV),
	body: U,
	createdAt: VI,
	editedAt: V(J(VI)),
	url: J(U),
	reviewUrl: V(J(U)),
	reactions: V(K(nH)),
	canEdit: V(W)
}), sH = G({
	id: Z,
	path: Z,
	line: J(BI),
	side: iH,
	isResolved: W,
	isOutdated: W,
	comments: K(oH),
	commentCount: V(zI),
	nextCommentsCursor: V(Z),
	canResolve: V(W)
}), cH = G({
	...sH.fields,
	path: pF,
	line: pF
}), lH = q(["user", "team"]);
G({
	candidates: K(G({
		...QV.fields,
		id: Z,
		kind: lH,
		isRequested: W
	})),
	truncated: W
}), G({
	candidates: K(G({
		...$V.fields,
		description: J(U),
		isApplied: W
	})),
	truncated: W
});
var uH = G({
	oid: Z,
	messageHeadline: U,
	committedDate: VI,
	additions: V(zI),
	deletions: V(zI),
	authors: V(K(QV))
}), dH = G({
	inlineComment: W,
	rangeComment: V(W),
	reply: W,
	resolve: W,
	verdicts: KI(aH)
}), fH = G({
	changeRequest: W,
	comment: W,
	maintainerEdits: V(W)
}), pH = G({
	request: W,
	listCandidates: W,
	searchCandidates: V(W)
}), mH = q(["host", "environment"]), hH = q(["#", "!"]), gH = G({
	diff: W,
	comment: W,
	actions: KI(YV),
	mergeMethods: KI(JV),
	deleteBranch: V(W),
	updateMethods: V(KI(XV)),
	search: W,
	reactions: V(W),
	viewedFiles: V(mH),
	review: dH,
	reviewers: pH,
	edit: V(fH),
	stacks: V(W),
	stackActions: V(W),
	labels: V(W),
	mentions: V(W),
	referenceSigils: V(KI(hH)),
	checksAlwaysReport: V(W),
	withheldFileDiff: V(W)
}), _H = G({
	stackRebase: V(W),
	actions: KI(YV),
	comment: W,
	resolve: W,
	verdicts: KI(aH),
	requestReviewers: W,
	updateMethods: V(KI(XV)),
	labels: V(W),
	editChangeRequest: V(W),
	maintainerEdits: V(W)
}), vH = G({
	merge: W,
	squash: W,
	rebase: W,
	"fast-forward": V(W)
}), yH = G({
	number: BI,
	position: BI,
	size: BI,
	base: RI
}), bH = q(["public", "private"]), xH = G({
	stack: V(yH),
	provider: GB,
	host: Z,
	projectId: $I,
	projectTitle: Z,
	repository: Z,
	number: BI,
	title: Z,
	url: Z,
	author: J(QV),
	headBranch: RI,
	baseBranch: RI,
	state: BV,
	isDraft: W,
	mergeability: qV,
	rebaseRequired: V(W),
	additions: zI,
	deletions: zI,
	createdAt: VI,
	updatedAt: VI,
	observedAt: V(VF),
	viewerReviewRequested: W,
	labels: K($V),
	reviewDecision: V(HV),
	checksState: V(KV),
	visibility: V(bH)
}), SH = vF(Z, Z.check(X(4096)));
G({
	state: VV,
	involvement: V(zV),
	filters: V(GV),
	projectId: V($I),
	projectIds: V(K($I).check(X(100))),
	host: V(Z),
	limit: V(tI.check($F({
		minimum: 1,
		maximum: 500
	}))),
	cursors: V(SH),
	query: V(Z.check(X(200)))
});
var CH = G({
	host: Z,
	kind: GB,
	searchesOnHost: W,
	actions: V(KI(YV)),
	projectCount: BI,
	projectIds: V(K($I)),
	configured: W,
	detail: J(Z)
}), wH = G({
	projectId: $I,
	projectTitle: Z,
	message: Z
}), TH = G({
	viewers: vF(Z, Z),
	providers: K(CH),
	entries: K(xH),
	errors: K(wH),
	truncated: W,
	nextCursors: SH
}), EH = G({
	projectId: $I,
	host: V(Z),
	expectedAccountId: V(Z),
	allowStale: V(W),
	repository: Z,
	number: BI
});
G({
	...EH.fields,
	query: V(Z.check(X(100)))
}), G({ host: Z }), G({
	accountId: Z,
	host: Z,
	provider: GB,
	viewer: Z
}), G({
	accountId: Z,
	host: Z,
	provider: GB,
	viewer: Z,
	projectTitle: Z,
	workspaceRoot: Z
}), G({ threads: K(G({
	id: QI,
	projectId: $I,
	title: U,
	archivedAt: J(VI),
	settled: B(W)
})) }), G({
	projectId: $I,
	repository: Z,
	number: BI,
	title: Z,
	url: Z,
	author: J(QV),
	state: BV,
	isDraft: W,
	createdAt: VI,
	updatedAt: V(VI),
	observedAt: V(VF)
}), G({
	provider: GB,
	projectId: $I,
	repository: Z,
	number: BI,
	title: Z,
	url: Z,
	state: BV,
	isDraft: V(W),
	headBranch: RI,
	baseBranch: RI,
	closedAt: V(J(U)),
	mergedAt: V(J(U)),
	updatedAt: VI,
	observedAt: V(VF),
	author: V(J(QV)),
	additions: V(zI),
	deletions: V(zI),
	changedFiles: V(zI),
	reviewDecision: V(J(HV)),
	checksState: V(J(KV)),
	mergeability: V(qV),
	rebaseRequired: V(W),
	stack: V(J(yH)),
	headSha: V(Z),
	autoMergeEnabled: V(W),
	autoMergeMethod: V(JV)
}), G({
	id: Z,
	number: BI,
	url: Z,
	base: RI,
	layers: K(G({
		number: BI,
		title: V(U),
		isDraft: V(W),
		headSha: V(Z),
		headBranch: RI,
		state: BV
	}))
});
var DH = G({
	projectId: $I,
	repository: Z,
	number: BI,
	additions: zI,
	deletions: zI
});
G({ refs: K(EH).check(X(500)) }), G({ stats: K(DH) }), G({
	kind: q([
		"labels",
		"authors",
		"references"
	]),
	projectId: V($I),
	projectIds: V(K($I).check(X(100))),
	host: V(Z),
	query: V(Z.check(X(100))),
	sigil: V(hH)
});
var OH = G({
	reference: Z,
	kind: q(["issue", "change-request"]),
	number: BI,
	title: U,
	state: q([
		"open",
		"closed",
		"merged"
	])
});
G({
	labels: K($V),
	authors: K(QV),
	references: K(OH).pipe(Y(z([]))),
	truncated: W
}), G({
	reference: V(EH),
	filesViewedOnly: V(W)
}), G({
	reference: EH,
	state: BV,
	isDraft: V(W)
});
var kH = G({
	id: Z,
	removedAt: VI,
	reason: J(U)
}), AH = G({
	provider: GB,
	capabilities: gH,
	viewerPermissions: _H,
	projectId: $I,
	projectTitle: Z,
	workspaceRoot: Z,
	repository: Z,
	number: BI,
	title: Z,
	body: U,
	url: Z,
	author: J(QV),
	state: BV,
	isDraft: W,
	mergeability: qV,
	rebaseRequired: V(W),
	additions: zI,
	deletions: zI,
	changedFiles: zI,
	headBranch: RI,
	headRepositoryNameWithOwner: V(J(Z)),
	headSha: V(Z),
	baseBranch: RI,
	createdAt: VI,
	updatedAt: VI,
	observedAt: V(VF),
	mergedAt: J(VI),
	mergeCommitSha: V(Z),
	mergedBy: V(QV),
	closedAt: J(VI),
	reviewers: K(QV),
	labels: K($V),
	checks: K(eH),
	mergeCapabilities: vH,
	viewer: V(Z),
	baseComparison: V(ZV),
	behindBy: V(zI),
	autoMergeEnabled: V(W),
	autoMergeMethod: V(JV),
	workflowApprovalsRequired: V(zI),
	mergeQueueRemoval: V(kH),
	maintainerCanModify: V(W),
	visibility: V(bH)
});
G({
	observedAt: V(VF),
	state: BV,
	checks: K(eH)
});
var jH = G({
	author: V(J(QV)),
	reviewers: V(K(QV)),
	comments: K(rH),
	commentCount: zI,
	commentsTruncated: W,
	reviewThreadsTruncated: V(W),
	reviewThreads: K(sH),
	overviewThreads: V(K(cH)),
	commits: K(uH),
	reactions: V(K(nH))
});
G({
	...AH.fields,
	...jH.fields,
	author: J(QV),
	reviewers: K(QV)
}), G({
	...EH.fields,
	cursor: V(Z),
	commit: V(Z),
	path: V(Z)
});
var MH = G({
	path: Z,
	additions: hF,
	deletions: hF
});
G({
	patch: U,
	truncated: W,
	nextCursor: J(Z),
	omittedFileStats: V(K(MH)),
	withheldFilesReadable: V(W)
}), G({
	...EH.fields,
	commit: V(Z),
	changeType: q([
		"change",
		"rename-pure",
		"rename-changed",
		"new",
		"deleted"
	]),
	oldPath: oI,
	newPath: oI
}), G({
	oldContents: U,
	newContents: U
});
var NH = U.check(iI(), X(4096));
G({
	files: K(G({
		path: NH,
		state: q([
			"unviewed",
			"viewed",
			"dismissed"
		])
	})),
	truncated: W
});
var PH = G({
	additions: zI,
	deletions: zI
});
J(G({
	code: PH,
	tests: PH,
	mocks: PH,
	generated: PH,
	docs: PH.pipe(Y(z({
		additions: 0,
		deletions: 0
	})))
}));
var FH = 500;
G({
	...EH.fields,
	files: K(G({
		path: NH,
		viewed: W,
		revision: V(Z.check(X(256)))
	})).check(X(FH))
});
var IH = G({
	number: BI,
	headSha: Z
});
G({
	stackNumber: V(BI),
	expectedStackHeads: V(K(IH)),
	expectedHeadSha: V(Z),
	...EH.fields,
	action: YV,
	mergeMethod: V(JV),
	updateMethod: V(XV),
	replyWithSummary: V(H(!0))
});
var LH = U.check(iI()).check(X(65536));
G({
	...EH.fields,
	body: LH
}), G({
	...EH.fields,
	title: V(Z.check(X(1024))),
	body: V(U.check(X(65536))),
	maintainerCanModify: V(W)
}), G({
	...EH.fields,
	commentId: Z,
	kind: q(["issue-comment", "review-comment"]),
	body: LH
});
var RH = SF([
	G({
		kind: H("added"),
		newLine: BI
	}),
	G({
		kind: H("deleted"),
		oldLine: BI
	}),
	G({
		kind: H("context"),
		oldLine: BI,
		newLine: BI,
		side: iH
	})
]), zH = G({
	path: Z,
	oldPath: V(Z),
	position: RH,
	startPosition: V(RH),
	body: LH
});
G({
	...EH.fields,
	verdict: aH,
	body: U.check(X(65536)),
	comments: K(zH)
}), G({
	...EH.fields,
	threadId: Z,
	cursor: Z
}), G({
	comments: K(oH),
	nextCursor: J(Z),
	hiddenCount: V(zI)
}), G({
	...EH.fields,
	threadId: Z,
	body: LH
}), G({
	...EH.fields,
	threadId: Z,
	resolved: W
}), G({
	...EH.fields,
	subjectId: V(Z),
	content: tH,
	reacted: W
}), G({
	...EH.fields,
	reviewers: K(G({
		id: Z,
		kind: lH
	})).check(nI(1), X(25)),
	requested: W
}), G({
	...EH.fields,
	labels: K(Z).check(nI(1), X(25)),
	applied: W
});
var BH = q([
	"cli-missing",
	"cli-unauthenticated",
	"provider-unsupported",
	"repository-without-project"
]);
AI()("PullRequestUnavailableError", {
	reason: BH,
	provider: V(GB),
	listResult: V(TH),
	requirement: V(Z),
	repository: V(Z),
	host: V(Z),
	cause: V(uI())
}, { httpApiStatus: 503 }), AI()("PullRequestOperationError", {
	operation: U,
	detail: Z,
	reason: V(H("not-found")),
	listResult: V(TH),
	cause: V(uI())
}, { httpApiStatus: 502 });
// ../contracts/src/project.ts
var VH = 200, HH = 500, UH = 512, WH = 512, GH = G({
	id: Z,
	name: Z,
	command: Z,
	icon: q([
		"play",
		"test",
		"lint",
		"configure",
		"build",
		"debug"
	]),
	runOnWorktreeCreate: W,
	runOnSettle: V(W),
	stopOnSettle: V(W),
	async: V(W),
	previewUrl: V(Z),
	autoOpenPreview: V(W)
}), KH = G({
	path: Z,
	name: Z.check(X(128)),
	discovered: V(W)
}), qH = K(KH.mapFields(RP(["discovered"]))).check(X(128)), JH = K(KH).check(X(128)), YH = q([
	"gray",
	"red",
	"orange",
	"amber",
	"yellow",
	"lime",
	"green",
	"emerald",
	"teal",
	"cyan",
	"sky",
	"blue",
	"indigo",
	"violet",
	"purple",
	"fuchsia",
	"pink",
	"rose"
]), XH = Z.check(X(64), BF(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)), ZH = Z.check(X(32)), QH = Z.check(X(32), BF(/^[\p{L}\p{N}][\p{L}\p{N}\p{M}\u200c\u200d]*$/u)), $H = G({
	kind: H("lucide"),
	name: XH,
	color: YH
}), eU = G({
	kind: H("emoji"),
	emoji: ZH
}), tU = G({
	kind: H("monogram"),
	text: QH,
	color: YH
});
Z.check(X(1024), BF(/\.(?:avif|gif|icns|ico|jpe?g|png|svg|webp)$/i));
var nU = SF([
	$H,
	eU,
	tU
]), rU = [
	G({
		...$H.fields,
		monogramText: V(QH),
		monogram: V(QH)
	}),
	eU,
	tU
], iU = (e) => {
	if (e.kind !== "lucide") return e;
	let t = e.monogramText ?? e.monogram;
	return t === void 0 ? {
		kind: "lucide",
		name: e.name,
		color: e.color
	} : {
		kind: "monogram",
		text: t,
		color: e.color
	};
};
SF(rU).pipe(AF(cF(nU), oj({
	decode: iU,
	encode: (e) => e
})));
var aU = JI(rU, "kind").pipe(AF(J(cF(nU)), oj({
	decode: (e) => YI(e) ? null : iU(e),
	encode: (e) => e
})));
G({
	projects: K(G({
		id: $I,
		title: Z,
		workspaceRoot: Z,
		repositoryIdentity: V(J(mV)),
		faviconPath: V(J(Z)),
		projectIcon: V(J(aU)),
		defaultModelSelection: J(RV),
		defaultThreadEnvMode: V(J(oV)),
		autoPull: V(W),
		scripts: K(GH),
		trackedFolders: V(JH),
		pinnedAt: V(J(VI)),
		archivedAt: V(J(VI)),
		createdAt: VI,
		updatedAt: VI,
		deletedAt: J(VI)
	})),
	updatedAt: VI
});
var oU = G({
	title: Z,
	workspaceRoot: Z,
	createWorkspaceRootIfMissing: V(W),
	defaultModelSelection: V(J(RV)),
	scripts: V(K(GH)),
	trackedFolders: V(qH)
}), sU = G({
	title: V(Z),
	workspaceRoot: V(Z),
	defaultModelSelection: V(J(RV)),
	autoPull: V(W),
	projectIcon: V(J(nU)),
	faviconPath: V(J(Z)),
	defaultThreadEnvMode: V(J(oV)),
	scripts: V(K(GH)),
	trackedFolders: V(qH.annotate({ description: "Extra folders by absolute path. Replaces the whole list." })),
	pinned: V(W),
	archived: V(W.annotate({ description: "Threads and files are kept." }))
});
SF([
	G({
		type: H("project.create"),
		commandId: tL,
		projectId: $I,
		...oU.fields
	}),
	G({
		type: H("project.update"),
		commandId: tL,
		projectId: $I,
		...sU.fields,
		trackFolders: V(qH),
		untrackFolders: V(K(Z))
	}),
	G({
		type: H("project.delete"),
		commandId: tL,
		projectId: $I,
		force: V(W)
	})
]), AI()("ProjectMutationError", {
	commandId: tL,
	message: U,
	cause: V(uI())
});
var cU = q(["file", "directory"]);
G({
	cwd: Z,
	query: NI.check(X(256)),
	limit: BI.check(QF(VH)),
	kind: V(cU),
	imageOnly: V(W)
});
var lU = G({
	path: Z,
	kind: cU,
	ignored: V(W)
});
G({
	entries: K(lU),
	truncated: W
}), G({
	cwd: Z,
	query: U.check(iI(), X(256)),
	limit: BI.check(QF(HH)),
	caseSensitive: W,
	wholeWord: W,
	useRegex: W
}), G({
	matches: K(G({
		path: Z,
		lineNumber: BI,
		lineContent: U,
		matchRanges: K(G({
			start: zI,
			end: zI
		}))
	})),
	truncated: W,
	regexFallbackError: V(U)
}), G({
	cwd: Z,
	directoryPath: V(NI)
}), G({
	entries: K(lU),
	truncated: W
}), G({
	cwd: Z,
	query: B(NI.check(X(256)))
}), G({
	files: K(G({
		path: Z,
		byteLength: zI
	})),
	truncated: W
});
var uU = q([
	"workspace_root_not_found",
	"workspace_root_create_failed",
	"workspace_root_stat_failed",
	"workspace_root_not_directory",
	"search_index_create_failed",
	"search_index_scan_timed_out",
	"search_index_search_failed",
	"directory_list_failed"
]);
AI()("ProjectSearchEntriesError", {
	cwd: V(Z),
	queryLength: V(zI),
	limit: V(BI),
	failure: V(uU),
	normalizedCwd: V(Z),
	timeout: V(Z),
	detail: V(Z),
	message: Z,
	cause: V(uI())
}), AI()("ProjectSearchContentsError", {
	cwd: V(Z),
	queryLength: V(zI),
	limit: V(BI),
	failure: V(uU),
	normalizedCwd: V(Z),
	timeout: V(Z),
	detail: V(Z),
	message: Z,
	cause: V(uI())
}), AI()("ProjectListEntriesError", {
	cwd: V(Z),
	failure: V(uU),
	normalizedCwd: V(Z),
	timeout: V(Z),
	detail: V(Z),
	message: Z,
	cause: V(uI())
}), G({
	cwd: Z,
	relativePath: oI.check(X(WH)),
	allowMissing: V(W)
}), G({
	relativePath: oI,
	contents: U,
	byteLength: zI,
	truncated: W,
	exists: V(W)
});
var dU = q([
	"workspace_path_outside_root",
	"resolved_path_outside_root",
	"path_not_file",
	"binary_file",
	"operation_failed",
	"stale_file"
]), fU = q([
	"realpath-workspace-root",
	"realpath-target",
	"open",
	"stat",
	"read",
	"close",
	"make-directory",
	"write-file"
]);
AI()("ProjectReadFileError", {
	cwd: V(Z),
	relativePath: V(oI),
	failure: V(dU),
	resolvedPath: V(oI),
	resolvedWorkspaceRoot: V(Z),
	operation: V(fU),
	operationPath: V(oI),
	message: Z,
	cause: V(uI())
}), G({
	cwd: Z,
	relativePath: oI.check(X(UH)),
	contents: U,
	encoding: B(q(["utf8", "base64"])),
	expectedSha256: B(U.check(BF(/^[0-9a-f]{64}$/)))
}), G({ relativePath: oI }), G({ projectId: $I }), G({ name: Z.check(X(200)) }), G({
	projectId: $I,
	workspaceRoot: Z,
	commitError: B(Z)
}), G({ threadId: QI }), G({ projectId: $I }), AI()("ProjectWriteFileError", {
	cwd: V(Z),
	relativePath: V(oI),
	failure: V(dU),
	resolvedPath: V(oI),
	resolvedWorkspaceRoot: V(Z),
	operation: V(fU),
	operationPath: V(oI),
	message: Z,
	cause: V(uI())
});
var pU = Z.check(X(64), BF(/^[^\p{Cc}]+$/u)), mU = G({
	id: pU,
	name: Z.check(X(48)),
	kind: q(["persistent", "incognito"])
}), hU = "default", gU = SF([NI, SL]).pipe(JP({
	settingsSecret: !0,
	settingsSecretReference: !0
}));
tF(SL), AI()("SettingsSecretUnresolvedError", { provider: U }), SF([IF("Resolved", {}), IF("Failed", { detail: U })]);
// ../contracts/src/device.ts
var _U = q(["ios", "android"]), vU = Z.check(X(128)), yU = vU.check(BF(/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/), zF((e) => e !== "local" || "The local host id is reserved.")), bU = G({
	kind: H("ssh").pipe(PF(z("ssh"))),
	id: yU,
	label: Z,
	target: Z.check(BF(/^[^\s-][^\s]*$/)),
	identityFile: V(Z),
	port: V(tI.check($F({
		minimum: 1,
		maximum: 65535
	})))
}), xU = G({
	kind: H("eas"),
	id: yU,
	label: Z,
	appId: V(Z),
	accessToken: gU.pipe(PF(z("")), JP({ settingsSecret: !0 })),
	maxSessionMinutes: tI.check($F({
		minimum: 1,
		maximum: 115
	})).pipe(PF(z(30))),
	idleMinutes: tI.check($F({
		minimum: 1,
		maximum: 60
	})).pipe(PF(z(10))),
	maxConcurrentSessions: tI.check($F({
		minimum: 1,
		maximum: 20
	})).pipe(PF(z(2)))
}).check(zF((e) => e.idleMinutes < e.maxSessionMinutes || "Idle minutes must be smaller than session minutes.")), SU = G({
	kind: H("simlock"),
	id: yU,
	label: Z,
	gatewayUrl: Z.check(BF(/^https?:\/\/[^\s/]+\/?$/)),
	agentToken: gU.pipe(PF(z("")), JP({ settingsSecret: !0 })),
	maxLeases: tI.check($F({
		minimum: 1,
		maximum: 20
	})).pipe(PF(z(2))),
	maxLeaseMinutes: tI.check($F({
		minimum: 5,
		maximum: 240
	})).pipe(PF(z(60)))
}), CU = zF((e) => new Set(e.map((e) => e.id)).size === e.length || "Device host ids must be unique."), wU = K(bU).check(CU), TU = K(xU).check(CU), EU = K(SU).check(CU);
G({
	hostId: V(vU),
	accessToken: V(gU)
}), G({
	signedInAs: U,
	credentialSource: q([
		"settings",
		"env",
		"eas-login"
	]),
	apps: K(G({
		id: U,
		fullName: U
	}))
}), G({
	gatewayUrl: V(NI),
	hostId: V(vU),
	agentToken: V(gU)
}), G({
	gatewayUrl: U,
	signedInAs: U,
	tokenSource: q([
		"entered",
		"settings",
		"env"
	])
}), AI()("DeviceSimlockIdentityError", { reason: U }), AI()("DeviceEasAccountError", { reason: U });
var DU = Z.check(X(256)), OU = G({
	hostId: vU,
	id: DU,
	platform: _U,
	name: Z,
	version: U,
	booted: W,
	physical: W
}), kU = G({
	platform: _U,
	available: W,
	reason: V(U)
}), AU = G({
	requiredVersion: U,
	installedVersions: K(U),
	runningVersion: J(U)
}), jU = G({
	hub: AU,
	agent: AU
}), MU = {
	id: vU,
	label: Z,
	platforms: K(kU),
	tools: V(jU),
	toolInspectionError: V(U),
	hubInstalled: W,
	agentDeviceInstalled: W
}, NU = G({
	...MU,
	kind: q(["local", "ssh"])
}), PU = G({
	...MU,
	kind: H("eas")
}), FU = G({
	...MU,
	kind: H("simlock")
}), IU = SF([
	NU,
	PU,
	FU
]), LU = q([
	"disabled",
	"idle",
	"installing",
	"starting",
	"ready",
	"failed"
]), RU = G({
	threadId: QI,
	hostId: vU,
	deviceId: DU,
	platform: _U,
	openedAt: U
}), zU = vF(vU, G({
	status: LU,
	detail: V(U),
	androidDiscoveryIncomplete: V(W),
	incompletePlatforms: V(K(_U))
})), BU = {
	supportsHostRetry: V(W),
	supportsToolUpdate: V(W),
	supportsToolInspection: V(W),
	supportsEasHosts: V(W),
	supportsSimlockHosts: V(W),
	hostStatus: LU,
	hostStatusDetail: V(U),
	hostStatuses: zU,
	devices: K(OU),
	sessions: K(RU),
	bootingDevices: V(K(G({
		...OU.fields,
		threadId: QI
	}))),
	onboardingCompleted: W,
	agentAccessEnabled: W,
	hubBasePath: U,
	revision: tI
}, VU = G({
	...BU,
	hosts: K(NU),
	easHosts: V(K(PU)),
	simlockHosts: V(K(FU))
}), HU = G({
	...BU,
	hosts: K(IU)
});
VU.pipe(AF(cF(HU), oj({
	decode: ({ easHosts: e, simlockHosts: t, ...n }) => ({
		...n,
		hosts: [
			...n.hosts,
			...e ?? [],
			...t ?? []
		]
	}),
	encode: (e) => ({
		...e,
		hosts: e.hosts.filter((e) => e.kind === "local" || e.kind === "ssh"),
		easHosts: e.hosts.filter((e) => e.kind === "eas"),
		simlockHosts: e.hosts.filter((e) => e.kind === "simlock")
	})
}))), G({
	updateTool: V(q(["hub", "agent"])),
	inspectOnly: V(W),
	retryHostId: V(vU)
}), G({
	enabled: V(W),
	agentAccessEnabled: V(W),
	onboardingCompleted: V(W)
}), G({
	threadId: QI,
	hostId: V(vU),
	deviceId: DU,
	platform: _U,
	boot: V(W)
}), G({
	hostId: V(vU),
	threadId: QI,
	deviceId: V(DU),
	shutdown: V(W)
}), G({
	hostId: V(vU),
	deviceId: DU,
	platform: _U
});
var UU = q(["light", "dark"]), WU = q([
	"small",
	"default",
	"large",
	"extra-large"
]), GU = q([
	"none",
	"grayscale",
	"red-green",
	"green-red",
	"blue-yellow"
]), KU = q([
	"portrait",
	"landscape_left",
	"portrait_upside_down",
	"landscape_right"
]);
G({
	hostId: vU,
	deviceId: DU,
	settings: G({
		appearance: V(UU),
		textSize: V(WU),
		reduceMotion: V(W),
		increaseContrast: V(W),
		reduceTransparency: V(W),
		showBorders: V(W),
		voiceOver: V(W),
		liquidGlass: V(q(["clear", "tinted"])),
		colorFilter: V(GU),
		networkEnabled: V(W),
		location: V(J(G({
			latitude: hF,
			longitude: hF
		})))
	}),
	foregroundApp: J(G({
		id: U,
		name: V(U),
		version: V(U)
	})),
	readAt: U
});
var qU = q([
	"camera",
	"microphone",
	"photos",
	"contacts",
	"calendar",
	"reminders",
	"location",
	"notifications",
	"motion",
	"media-library",
	"faceid"
]), JU = {
	hostId: V(vU),
	deviceId: DU
};
SF([
	G({
		...JU,
		type: H("setAppearance"),
		value: UU
	}),
	G({
		...JU,
		type: H("setTextSize"),
		value: WU
	}),
	G({
		...JU,
		type: H("setToggle"),
		setting: q([
			"reduceMotion",
			"increaseContrast",
			"reduceTransparency",
			"showBorders",
			"voiceOver",
			"networkEnabled"
		]),
		value: W
	}),
	G({
		...JU,
		type: H("setLiquidGlass"),
		value: q(["clear", "tinted"])
	}),
	G({
		...JU,
		type: H("setColorFilter"),
		value: GU
	}),
	G({
		...JU,
		type: H("setOrientation"),
		value: KU
	}),
	G({
		...JU,
		type: H("setLocation"),
		latitude: hF.check($F({
			minimum: -90,
			maximum: 90
		})),
		longitude: hF.check($F({
			minimum: -180,
			maximum: 180
		}))
	}),
	G({
		...JU,
		type: H("clearLocation")
	}),
	G({
		...JU,
		type: H("setPermission"),
		appId: Z,
		permission: qU,
		decision: q([
			"grant",
			"revoke",
			"reset"
		])
	}),
	G({
		...JU,
		type: H("openUrl"),
		url: Z
	}),
	G({
		...JU,
		type: H("launchApp"),
		appId: Z
	}),
	G({
		...JU,
		type: H("terminateApp"),
		appId: Z
	}),
	G({
		...JU,
		type: H("shake")
	}),
	G({
		...JU,
		type: H("sendPush"),
		appId: Z,
		payload: SF([U, vF(U, fF)])
	})
]), G(JU);
var YU = class extends AI()("DeviceHostUnavailableError", {
	hostId: vU,
	hostLabel: V(U),
	reason: U,
	cause: V(uI())
}) {
	get message() {
		return `${this.hostLabel ?? `Device host ${this.hostId}`} is unavailable: ${this.reason}`;
	}
}, XU = class extends AI()("DevicePlatformUnavailableError", {
	hostId: vU,
	platform: _U,
	reason: U
}) {
	get message() {
		return `${this.platform} devices are unavailable on host ${this.hostId}: ${this.reason}`;
	}
}, ZU = class extends AI()("DeviceNotFoundError", {
	hostId: vU,
	deviceId: DU
}) {
	get message() {
		return `Device ${this.deviceId} was not found on host ${this.hostId}.`;
	}
}, QU = class extends AI()("DeviceBootError", {
	hostId: vU,
	deviceId: DU,
	reason: q([
		"disk_space",
		"timeout",
		"launch_failed"
	]),
	diagnostics: V(U.check(X(2e3))),
	cause: uI()
}) {
	get message() {
		let e = {
			disk_space: "There is not enough free disk space on its device host.",
			timeout: "The device did not become ready in time.",
			launch_failed: "The simulator or emulator could not start."
		}[this.reason], t = `Device ${this.deviceId} failed to boot: ${e}`;
		return this.diagnostics ? `${t}\n\n${this.diagnostics}` : `${t} The device host sent no details. Try again or open another device; if it keeps failing, check the device on that host.`;
	}
}, $U = class extends AI()("DeviceOperationError", {
	operation: U,
	reason: q([
		"command_failed",
		"request_failed",
		"invalid_payload",
		"settings_failed",
		"hub_rejected",
		"package_manager_missing"
	]),
	exitCode: V(hF),
	cause: uI()
}) {
	get message() {
		let e = {
			command_failed: `The device command failed${this.exitCode === void 0 ? "" : ` (exit code ${this.exitCode})`}.`,
			request_failed: "Could not communicate with device support. Try refreshing devices.",
			invalid_payload: "The device request could not be encoded.",
			settings_failed: "Could not read or save device settings.",
			hub_rejected: "The device hub could not complete the request.",
			package_manager_missing: "Device support needs npm, which is not on the Atum server's PATH. Install npm (it comes with Node.js from nodejs.org), restart Atum, then retry."
		}[this.reason];
		return `Device ${this.operation} failed: ${e}`;
	}
}, eW = class extends AI()("DeviceActionUnavailableError", {
	operation: U,
	platform: _U,
	reason: q(["unsupported", "helper_missing"])
}) {
	get message() {
		return this.reason === "helper_missing" ? `Device ${this.operation} requires a helper missing from this install. Set up device support again.` : `Device ${this.operation} is not supported on ${this.platform}.`;
	}
};
SF([
	YU,
	XU,
	ZU,
	QU,
	$U,
	eW
]), G({
	hostStatuses: zU,
	hosts: K(IU),
	devices: K(OU),
	open: K(G({
		hostId: vU,
		deviceId: DU
	}))
}), G({
	deviceId: V(DU.annotate({ description: "Device id from `device_list`. Default: the booted or last used device." })),
	platform: V(_U.annotate({ description: "Needed with no `deviceId` when both platforms exist." })),
	hostId: V(vU.annotate({ description: "Host from `device_list`. Default local." }))
}), G({
	device: OU,
	agentDevice: G({
		command: U,
		targetArgs: K(U),
		session: U
	}),
	quickStart: U
}), G({
	deviceId: V(DU.annotate({ description: "Device. Default: the last one opened here." })),
	hostId: V(vU)
}), G({
	device: OU,
	screenshot: G({
		mimeType: H("image/png"),
		data: U,
		width: tI,
		height: tI
	})
}), G({
	deviceId: V(DU.annotate({ description: "Device to close. None: close all here." })),
	hostId: V(vU),
	shutdown: V(W.annotate({ description: "Also turn it off. Default false." }))
}), SF([
	class extends AI()("DeviceToolUnavailableError", {
		reason: U,
		cause: V(uI())
	}) {
		get message() {
			return this.reason;
		}
	},
	YU,
	XU,
	ZU,
	QU,
	$U,
	eW
]);
// ../contracts/src/usageLimitSourceId.ts
var tW = U.pipe(EF("UsageLimitSourceId")), nW = q([
	"claude",
	"codex",
	"grok",
	"cursor",
	"opencode",
	"antigravity",
	"pi",
	"muse"
]), rW = Z.check(BF(/^\d{4}-\d{2}-\d{2}$/)).pipe(EF("UsageDay")), iW = q(["day", "hour"]), aW = q([
	"providerReported",
	"modelPriced",
	"unpriced"
]), oW = G({
	uncachedInputTokens: zI,
	cachedInputTokens: zI,
	cacheCreationTokens: zI,
	outputTokens: zI,
	reasoningTokens: zI
}), sW = G({
	input: hF,
	cacheRead: hF,
	cacheWrite: hF,
	output: hF
}), cW = G({
	day: rW,
	hourStart: V(Z),
	provider: nW,
	model: Z,
	sourcePath: V(Z),
	totals: oW,
	costUsd: hF,
	cacheSavingsUsd: hF,
	categoryCostUsd: V(sW),
	fastCostUsd: V(hF),
	ultrafastCostUsd: V(hF),
	speedPremiumUsd: V(hF),
	costSource: aW,
	records: zI,
	unpricedRecords: zI,
	unpricedTokens: V(zI),
	sessions: zI
}), lW = G({
	fingerprint: G({
		hostId: Z,
		provider: nW,
		resolvedHomePath: Z,
		volumeId: U,
		physicalSourceId: B(Z)
	}),
	status: q([
		"ok",
		"missing",
		"partial",
		"failed"
	]),
	scannedFiles: zI,
	skippedFiles: zI,
	malformedRecords: zI,
	distinctSessions: zI,
	message: J(Z),
	refreshing: B(H(!0))
}), uW = G({
	status: q([
		"fresh",
		"cached",
		"unavailable"
	]),
	source: Z,
	fetchedAt: J(U),
	knownModels: zI
}), dW = G({
	provider: V(Z),
	model: Z
}), fW = G({
	include: V(K(dW)),
	exclude: V(K(dW))
});
G({
	sinceDay: rW,
	untilDay: rW,
	timeZone: Z,
	resolution: V(iW),
	sinceTime: V(Z),
	untilTime: V(Z),
	awaitRefresh: V(W),
	provisional: V(W),
	modelFilter: V(fW)
}), G({
	contractVersion: hF,
	readAt: U,
	timeZone: Z,
	sinceDay: rW,
	untilDay: rW,
	buckets: KI(cW),
	sources: KI(lW),
	pricing: uW,
	scanDurationMs: zI,
	modelFilter: V(fW)
}), AI()("UsageReadError", {
	reason: q(["scanFailed", "invalidWindow"]),
	detail: Z,
	cause: V(uI())
});
// ../contracts/src/keybindings.ts
var pW = 64, mW = 256, hW = [
	"thread.jump.1",
	"thread.jump.2",
	"thread.jump.3",
	"thread.jump.4",
	"thread.jump.5",
	"thread.jump.6",
	"thread.jump.7",
	"thread.jump.8",
	"thread.jump.9"
], gW = [
	"modelPicker.jump.1",
	"modelPicker.jump.2",
	"modelPicker.jump.3",
	"modelPicker.jump.4",
	"modelPicker.jump.5",
	"modelPicker.jump.6",
	"modelPicker.jump.7",
	"modelPicker.jump.8",
	"modelPicker.jump.9"
], _W = [
	"thread.stop",
	"thread.steerQueuedMessage",
	"thread.editQueuedMessage",
	"thread.previous",
	"thread.next",
	"thread.copyReference",
	"thread.settle",
	"thread.pin",
	"thread.regenerateTitle",
	"thread.undo",
	...hW
], vW = [
	"atum.mode.toggle",
	"workspace.focusNext",
	"workspace.focusPrevious",
	"sidebar.toggle",
	"navigation.back",
	"navigation.forward",
	"terminal.toggle",
	"terminal.split",
	"terminal.splitVertical",
	"terminal.new",
	"terminal.close",
	"rightPanel.toggle",
	"rightPanel.new",
	"threadPanel.toggle",
	"rightPanel.toggleMaximized",
	"rightPanel.close",
	"view.reopenClosed",
	"pullRequest.copyNumber",
	"diff.toggle",
	"preview.toggle",
	"preview.refresh",
	"preview.focusUrl",
	"preview.zoomIn",
	"preview.zoomOut",
	"preview.resetZoom",
	"preview.find",
	"commandPalette.toggle",
	"filePicker.toggle",
	"projectSearch.toggle",
	"usage.open",
	"theme.select",
	"appearance.cycle",
	"themeEditor.toggle",
	"composer.stash",
	"composer.sendAlternate",
	"composer.sendBackground",
	"composer.sendAndNewThread",
	"composer.dictation",
	"composer.host",
	"composer.cycleHost",
	"composer.effort",
	"composer.increaseEffort",
	"composer.decreaseEffort",
	"composer.mode",
	"composer.workspace",
	"composer.previousWorktree",
	"composer.branch",
	"chat.new",
	"chat.newLocal",
	"chat.newWithoutProject",
	"chat.find",
	"editor.openFavorite",
	"usage.cost",
	"usage.tokens",
	"usage.limits",
	"usage.period.day",
	"usage.period.week",
	"usage.period.month",
	"usage.period.quarter",
	"modelPicker.toggle",
	"modelPicker.previousProvider",
	"modelPicker.nextProvider",
	...gW,
	..._W
], yW = dF([
	H("script."),
	oI.check(X(24), BF(/^[a-z0-9][a-z0-9-]*$/)),
	H(".run")
]), bW = SF([q(vW), yW]);
K(G({
	key: NI.check(nI(1), X(pW)),
	command: bW,
	when: V(NI.check(nI(1), X(mW)))
})).check(X(256));
var xW = G({
	key: U.check(nI(1), X(pW)),
	metaKey: W,
	ctrlKey: W,
	shiftKey: W,
	altKey: W,
	modKey: W
});
G({
	command: bW,
	shortcut: xW
});
var SW = wF(() => CW), CW = SF([
	G({
		type: H("identifier"),
		name: oI
	}),
	G({
		type: H("not"),
		node: SW
	}),
	G({
		type: H("and"),
		left: SW,
		right: SW
	}),
	G({
		type: H("or"),
		left: SW,
		right: SW
	})
]);
KI(G({
	command: bW,
	shortcut: xW,
	whenAst: V(CW)
}).annotate({ parseOptions: { onExcessProperty: "ignore" } })).check(X(256)), AI()("KeybindingsConfigParseError", {
	configPath: U,
	detail: U,
	cause: V(uI())
});
// ../../node_modules/.pnpm/effect@4.1.5_patch_hash=14a7acd734809d8dddbf2c19c4ec01fdd2ffae60a612de42b5ed29860216052a/node_modules/effect/dist/reactivity/Reactivity.js
var wW = "~effect/reactivity/Reactivity", TW = /*#__PURE__*/ Ub("effect/reactivity/Reactivity"), EW = /*#__PURE__*/ DO(() => {
	let e = /* @__PURE__ */ new Map(), t = (t) => {
		let n = /* @__PURE__ */ new Set();
		for (let r of t) e.get(r)?.forEach((e) => {
			n.has(e) || (n.add(e), e());
		});
	}, n = (e) => {
		let n = /* @__PURE__ */ new Set();
		MW(e, (e) => n.add(e)), t(n);
	}, r = (e) => XO((t) => {
		let r = dx(t, DW);
		return r ? MW(e, (e) => {
			r.add(e);
		}) : n(e), OO;
	}), i = (e, t) => BO(t, r(e)), a = (t, n) => {
		let r = [];
		return MW(t, (t) => {
			r.push(t);
			let i = e.get(t);
			i === void 0 && (i = /* @__PURE__ */ new Set(), e.set(t, i)), i.add(n);
		}), () => {
			for (let t = 0; t < r.length; t++) {
				let i = e.get(r[t]);
				i !== void 0 && (i.delete(n), i.size === 0 && e.delete(r[t]));
			}
		};
	}, o = (e, t) => jO(function* () {
		let n = yield* YO(), r = px(n, WE), i = yield* rz(), o = f_(lk(n), ER(r)), s = !1, c = !1, l = !1, u = (e) => {
			e._tag === "Failure" ? (l = !0, c = !1, s = !1, f(), cz(i, e.cause)) : (oz(i, e.value), c ? (c = !1, o(t).addObserver(u)) : s = !1);
		};
		function d() {
			l || (s ? c = !0 : (s = !0, o(t).addObserver(u)));
		}
		let f = a(e, d);
		return yield* JE(r, DO(f)), d(), i;
	}), s = (e, t) => o(e, t).pipe(HO(yB), xB), c = (e) => EO(() => {
		let n = /* @__PURE__ */ new Set();
		return e.pipe(QO(DW, n), nk((e) => DO(() => t(n))));
	});
	return TW.of({
		[wW]: wW,
		mutation: i,
		query: o,
		stream: s,
		invalidateUnsafe: n,
		invalidate: r,
		registerUnsafe: a,
		withBatch: c
	});
}), DW = class extends (/*#__PURE__*/ Ub()("effect/reactivity/Reactivity/PendingInvalidation")) {}, OW = /*#__PURE__*/ R(2, (e, t) => TW.use((n) => n.mutation(t, e))), kW = (e) => TW.use((t) => t.invalidate(e)), AW = /*#__PURE__*/ uD(TW)(EW);
function jW(e) {
	switch (typeof e) {
		case "string":
		case "number":
		case "bigint":
		case "boolean": return String(e);
		default: return V_(e);
	}
}
var MW = (e, t) => {
	if (Array.isArray(e)) for (let n = 0; n < e.length; n++) t(jW(e[n]));
	else for (let n in e) {
		t(n);
		let r = e[n];
		for (let e = 0; e < r.length; e++) t(`${n}:${jW(r[e])}`);
	}
}, NW = "~effect/SubscriptionRef", PW = (e) => R_(e, NW);
({ ...ay });
var FW = (e) => bB(e.pubsub), IW = (e) => DO(() => e.value), LW = (e, t) => {
	e.value = t, GR(e.pubsub, t);
}, RW = /*#__PURE__*/ R(2, (e, t) => e.semaphore.withPermit(DO(() => LW(e, t)))), zW = Z.check(X(2048));
K(zW).check(X(32));
var BW = U.check(X(512)), VW = Z.check(X(128)), HW = tI.check($F({
	minimum: 240,
	maximum: 3840
})), UW = zF(({ width: e, height: t }) => e * t <= 8294400 || "Viewport area must not exceed 8294400 pixels."), WW = G({
	width: HW,
	height: HW
}).check(UW);
G({
	width: tI.check(YF(0)),
	height: tI.check(YF(0))
});
var GW = [
	"iphone-se",
	"iphone-xr",
	"iphone-12-pro",
	"iphone-14-pro-max",
	"pixel-7",
	"samsung-galaxy-s8-plus",
	"samsung-galaxy-s20-ultra",
	"ipad-mini",
	"ipad-air",
	"ipad-pro",
	"surface-pro-7",
	"surface-duo",
	"galaxy-z-fold-5",
	"asus-zenbook-fold",
	"samsung-galaxy-a51-71",
	"nest-hub",
	"nest-hub-max"
];
q(GW);
var KW = [
	"desktop-1920x1080",
	"desktop-1440x900",
	"laptop-1366x768",
	"laptop-1280x800",
	"ipad-pro-11",
	"iphone-15-pro",
	"pixel-8",
	"galaxy-s24"
], qW = q([...GW, ...KW]), JW = SF([
	IF("fill", {}),
	IF("freeform", { ...WW.fields }).check(UW),
	IF("preset", {
		...WW.fields,
		presetId: qW
	}).check(UW)
]), YW = { _tag: "fill" }, XW = q([
	.25,
	.33,
	.5,
	.67,
	.75,
	.8,
	.9,
	1,
	1.1,
	1.25,
	1.5,
	1.75,
	2,
	2.5,
	3,
	4,
	5
]), ZW = q([
	"system",
	"light",
	"dark"
]), QW = "system", $W = G({
	id: U,
	fileName: U
}), eG = SF([
	IF("Idle", {}),
	IF("Loading", {
		url: zW,
		title: BW
	}),
	IF("Success", {
		url: zW,
		title: BW
	}),
	IF("LoadFailed", {
		url: zW,
		title: BW,
		code: tI,
		description: U,
		download: V($W)
	})
]), tG = q(["desktop", "server"]);
G({
	need: q(["sandbox", "libraries"]),
	command: U
});
var nG = G({
	threadId: Z,
	tabId: VW,
	navStatus: eG,
	canGoBack: W,
	canGoForward: W,
	viewport: V(JW),
	colorScheme: V(ZW),
	zoomFactor: V(XW),
	profileId: V(pU),
	runtime: V(tG),
	headless: V(W),
	automationOwner: V(U),
	reveal: V(W),
	revealRequest: V(G({
		id: U,
		force: W
	})),
	updatedAt: U
});
G({
	threadId: QI,
	url: V(zW),
	viewport: V(JW),
	profileId: V(pU),
	runtime: V(tG),
	colorScheme: V(ZW),
	zoomFactor: V(XW),
	reveal: V(W)
}), G({
	threadId: QI,
	tabId: VW,
	navStatus: eG,
	canGoBack: W,
	canGoForward: W
}), G({
	threadId: QI,
	tabId: VW,
	viewport: JW
}), G({
	threadId: QI,
	tabId: VW,
	colorScheme: V(ZW),
	zoomFactor: V(XW),
	hardReload: V(W),
	clear: V(q(["cookies", "cache"]))
}), G({
	threadId: QI,
	tabId: V(VW)
});
var rG = q([30, 60]);
G({
	profiles: K(mU).check(X(24)),
	defaultProfileId: pU,
	recordingFrameRate: V(rG)
}), G({ profileId: pU }), G({ threadId: QI }), G({
	sessions: K(nG),
	serverEpoch: Z,
	revision: zI
});
var iG = G({
	threadId: Z,
	tabId: VW,
	createdAt: U,
	serverEpoch: Z,
	revision: BI
});
SF([
	G({
		...iG.fields,
		type: H("opened"),
		snapshot: nG
	}),
	G({
		...iG.fields,
		type: H("navigated"),
		snapshot: nG
	}),
	G({
		...iG.fields,
		type: H("resized"),
		snapshot: nG,
		request: V(G({
			hardReload: V(W),
			clear: V(q(["cookies", "cache"]))
		}))
	}),
	G({
		...iG.fields,
		type: H("failed"),
		url: zW,
		title: BW,
		code: tI,
		description: U,
		download: V($W)
	}),
	G({
		...iG.fields,
		type: H("closed")
	})
]);
var aG = tI.check(YF(0)).check(ZF(65536)), oG = G({
	host: Z,
	port: aG,
	url: zW,
	processName: J(Z),
	pid: J(tI.check(YF(0))),
	terminal: J(G({
		threadId: QI,
		terminalId: Z
	})),
	agent: B(J(G({ threadId: QI })))
});
G({
	pid: BI,
	port: aG
}), AI()("PreviewStopLocalServerError", {
	reason: q([
		"not-found",
		"shared-group",
		"unsupported",
		"signal-failed"
	]),
	cause: V(uI())
}), G({
	servers: K(oG),
	scannedAt: U,
	configuredUrlProbing: V(H(!0))
});
var sG = class extends AI()("PreviewSessionLookupError", {
	threadId: U,
	tabId: U
}) {
	get message() {
		return `Unknown preview session: thread=${this.threadId}, tab=${this.tabId}`;
	}
}, cG = class extends AI()("PreviewInvalidUrlError", {
	inputLength: hF,
	reason: q([
		"empty",
		"parse",
		"unsupported-protocol",
		"unexpected"
	]),
	protocol: V(U),
	cause: uI()
}) {
	get message() {
		let e = this.protocol === void 0 ? "" : `: ${this.protocol}`;
		return `Invalid preview URL (${this.reason}${e}; input length ${this.inputLength}). Use an http(s) URL or a schemeless host such as localhost:5173. With preview_open, omit url when creating a new tab to open a blank tab.`;
	}
}, lG = class extends AI()("PreviewControlRequiredError", { tabId: U }) {
	get message() {
		return "Take control of the server browser and use its viewer controls.";
	}
};
AI()("PreviewClearProfileError", {
	profileId: U,
	cause: uI()
}), SF([
	sG,
	cG,
	lG
]);
// ../contracts/src/settings.ts
var uG = q([
	"locale",
	"12-hour",
	"24-hour"
]), dG = "locale", fG = q(["stacked", "split"]), pG = "stacked", mG = q([
	"updated_at",
	"created_at",
	"manual"
]), hG = "updated_at", gG = q(["updated_at", "created_at"]), _G = "updated_at", vG = q([
	"repository",
	"repository_path",
	"separate"
]), yG = "repository", bG = hF.check($F({
	minimum: 1,
	maximum: 90
})), xG = 7, SG = 43200, CG = q([
	"today",
	"tomorrow",
	"monday",
	"tuesday",
	"wednesday",
	"thursday",
	"friday",
	"saturday",
	"sunday"
]), wG = K(SF([G({
	kind: H("after"),
	minutes: tI.check($F({
		minimum: 1,
		maximum: SG
	}))
}), G({
	kind: H("at"),
	day: CG,
	time: U.check(BF(/^([01]\d|2[0-3]):[0-5]\d$/))
})])).check(X(8)), TG = [
	{
		kind: "after",
		minutes: 60
	},
	{
		kind: "after",
		minutes: 180
	},
	{
		kind: "at",
		day: "today",
		time: "18:00"
	},
	{
		kind: "at",
		day: "tomorrow",
		time: "09:00"
	},
	{
		kind: "at",
		day: "monday",
		time: "09:00"
	}
], EG = tI.check($F({
	minimum: 40,
	maximum: 100
})), DG = 80, OG = tI.check($F({
	minimum: 50,
	maximum: 200
})), kG = 100, AG = tI.check($F({
	minimum: 0,
	maximum: 400
})), jG = 0, MG = tI.check($F({
	minimum: 12,
	maximum: 20
})), NG = tI.check($F({
	minimum: 12,
	maximum: 20
})), PG = tI.check($F({
	minimum: 10,
	maximum: 18
})), FG = tI.check($F({
	minimum: 8,
	maximum: 20
})), IG = 12, LG = q([
	"artwork",
	"nightly-artwork",
	"dev-artwork",
	"pill",
	"none"
]), RG = "artwork", zG = xW.check(zF((e) => e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.modKey || "Snapshot shortcut requires a modifier.")), BG = q([
	"shift",
	"meta",
	"control",
	"alt"
]), VG = SF([
	G({ kind: H("both-shift-keys") }),
	G({
		kind: H("modifier-pair"),
		modifier: BG
	}),
	zG
]), HG = q(["soft-pop", "camera-shutter"]), UG = "soft-pop", WG = { kind: "both-shift-keys" }, GG = q([
	"off",
	"notifications",
	"sound",
	"notifications-and-sound"
]), KG = q([
	"direct",
	"hold",
	"double-click"
]), qG = "hold", JG = SF([KG, W.pipe(AF(KG, oj({
	decode: (e) => e ? "hold" : "direct",
	encode: (e) => e === "hold"
})))]), YG = U.check(X(200)), XG = U.check(X(64)), ZG = q([
	"",
	"light",
	"dark",
	"system"
]), QG = YW, $G = q(["system", "app"]), eK = "system", tK = q(["panel", "main"]), nK = "panel", rK = q([
	"duckduckgo",
	"google",
	"bing",
	"brave",
	"kagi",
	"ecosia",
	"custom"
]), iK = "duckduckgo", aK = U.check(X(2048)), oK = vF(Z, tI.check($F({
	minimum: 0,
	maximum: 100
}))), sK = q(["red-green", "blue-orange"]), cK = q([
	"comfortable",
	"wide",
	"full"
]), lK = q(["label", "bars"]), uK = q([
	"showAll",
	"hideSuccessful",
	"hideAll",
	"zen"
]), dK = q([
	"status",
	"messages",
	"everything"
]), fK = G({
	provider: kL,
	model: Z
}), pK = K(fK), mK = vF(kL, G({
	hiddenModels: K(U).pipe(Y(z([]))),
	modelOrder: K(U).pipe(Y(z([])))
})), hK = q([
	"auto",
	"hold",
	"toggle"
]), gK = SF([G({ kind: H("default") }), G({
	kind: H("device"),
	deviceId: U,
	label: U
})]);
SF([
	G({
		kind: H("environment"),
		environmentId: eL
	}),
	G({
		kind: H("cloud"),
		environmentId: eL,
		provider: q(["openai", "xai"])
	}),
	G({
		kind: H("cloud"),
		environmentId: eL,
		provider: H("openrouter"),
		model: gV
	})
]);
var _K = aF(G({
	notificationMode: GG.pipe(Y(z("off"))),
	inAppNotificationsEnabled: W.pipe(Y(z(!1))),
	diffColorScheme: sK.pipe(Y(z("red-green"))),
	chatWidth: cK.pipe(Y(z("comfortable"))),
	effortDisplay: lK.pipe(Y(z("label"))),
	loadBalancingEnabled: W.pipe(Y(z(!1))),
	loadBalancingWeights: oK.pipe(Y(z({}))),
	appearanceContrast: OG.pipe(Y(z(kG))),
	panelAnimationDurationMs: AG.pipe(Y(z(jG))),
	browserDefaultViewport: JW.pipe(Y(z(QG))),
	browserDefaultZoomFactor: XW.pipe(Y(z(1))),
	browserDefaultAppearance: ZW.pipe(Y(z(QW))),
	browserRecordingFrameRate: rG.pipe(Y(z(30))),
	browserRecordingShowKeyPresses: W.pipe(Y(z(!1))),
	browserRecordingShowMousePresses: W.pipe(Y(z(!1))),
	browserLinkTarget: $G.pipe(Y(z(eK))),
	browserSearchEngine: rK.pipe(Y(z(iK))),
	browserCustomSearchUrl: aK.pipe(Y(z(""))),
	browserAutoShowFloatingPreview: W.pipe(Y(z(!0))),
	browserProfiles: K(mU).pipe(Y(z([]))),
	browserDefaultProfileId: pU.pipe(Y(z(hU))),
	confirmQuit: JG.pipe(Y(z(qG))),
	confirmThreadArchive: W.pipe(Y(z(!1))),
	confirmTerminalClose: W.pipe(Y(z(!0))),
	confirmThreadDelete: W.pipe(Y(z(!0))),
	confirmThreadUnpin: W.pipe(Y(z(!1))),
	diffFilesCollapsed: W.pipe(Y(z(!0))),
	diffIgnoreWhitespace: W.pipe(Y(z(!0))),
	diffLayout: fG.pipe(Y(z(pG))),
	environmentIdentificationMode: LG.pipe(Y(z(RG))),
	glassOpacity: EG.pipe(Y(z(DG))),
	fontSizeInterface: MG.pipe(Y(z(16))),
	fontSizePrompt: NG.pipe(Y(z(14))),
	fontSizeCode: PG.pipe(Y(z(13))),
	fontSizeTerminal: FG.pipe(Y(z(IG))),
	fontFamilyCode: YG.pipe(Y(z(""))),
	fontFamilyComposer: YG.pipe(Y(z(""))),
	fontFamilySans: YG.pipe(Y(z(""))),
	fontFamilyTerminal: YG.pipe(Y(z(""))),
	fontSmoothing: W.pipe(Y(z(!0))),
	onboardingCompletedAt: J(U).pipe(Y(z(null))),
	persistComposerContextStrip: W.pipe(Y(z(!1))),
	favorites: pK.pipe(Y(z([]))),
	providerModelPreferences: mK.pipe(Y(z({}))),
	pullRequestMergeMethodOverrides: vF(Z, JV).pipe(Y(z({}))),
	pullRequestLinksOpenInApp: W.pipe(Y(z(!0))),
	composerRichTextEnabled: W.pipe(Y(z(!0))),
	sendShortcut: q([
		"enter",
		"mod-enter-multiline",
		"mod-enter"
	]).pipe(Y(z("enter"))),
	followUpBehavior: q(["queue", "steer"]).pipe(Y(z("steer"))),
	sideThreadOpenTarget: tK.pipe(Y(z(nK))),
	proactivePanelsEnabled: W.pipe(Y(z(!1))),
	showSkillsInSlashMenu: W.pipe(Y(z(!0))),
	boringSidebarEnabled: W.pipe(Y(z(!1))),
	boringSidebarMultilineRows: W.pipe(Y(z(!1))),
	toolCallVisibility: uK.pipe(Y(z("showAll"))),
	screenReaderAnnouncements: dK.pipe(Y(z("status"))),
	screenReaderWindowTitle: W.pipe(Y(z(!1))),
	threadDetailsUsageEnabled: W.pipe(Y(z(!1))),
	threadDetailsItems: vF(U, W).pipe(Y(z({}))),
	sidebarWorkingShelfEnabled: W.pipe(Y(z(!0))),
	sidebarProjectGroupingMode: vG.pipe(Y(z(yG))),
	sidebarProjectGroupingOverrides: vF(Z, vG).pipe(Y(z({}))),
	sidebarProjectSortOrder: mG.pipe(Y(z(hG))),
	sidebarThreadSortOrder: gG.pipe(Y(z(_G))),
	timestampFormat: uG.pipe(Y(z(dG))),
	voiceMicrophone: U.pipe(Y(z(""))),
	voiceMicrophones: K(gK).pipe(Y(z([]))),
	voiceShortcutMode: hK.pipe(Y(z("auto"))),
	speechLanguage: SV.pipe(Y(z("auto"))),
	speechTranslateToEnglish: W.pipe(Y(z(!1))),
	speechCustomWords: yV.pipe(Y(z([]))),
	speechSilenceFiltering: W.pipe(Y(z(!0))),
	speechStreaming: W.pipe(Y(z(!0))),
	speechRemoveFillerWords: W.pipe(Y(z(!0))),
	speechPostProcessingPrompt: NV.pipe(Y(z({
		mode: "default",
		customInstructions: ""
	}))),
	speechCorrectionWord: PV.pipe(Y(z(""))),
	language: U.pipe(Y(z("en"))),
	snapShotEnabled: W.pipe(Y(z(!1))),
	snapShotIncludeAccessibility: W.pipe(Y(z(!0))),
	snapShotShortcut: VG.pipe(Y(z(WG))),
	snapShotPlaySound: W.pipe(Y(z(!0))),
	snapShotSound: HG.pipe(Y(z(UG))),
	snapShotFlash: W.pipe(Y(z(!0))),
	snapShotAnimations: W.pipe(Y(z(!0))),
	wordWrap: W.pipe(Y(z(!0))),
	mathRenderingEnabled: W.pipe(Y(z(!1)))
}))({}), vK = hF.check(HF(), XF(0)), yK = G({
	inputCostPerMillionTokens: vK,
	outputCostPerMillionTokens: vK,
	cacheReadCostPerMillionTokens: B(vK),
	cacheWriteCostPerMillionTokens: B(vK)
}), bK = (e) => NI.pipe(AF(U, aj({
	decode: (t) => z(t || e),
	encode: (e) => z(e)
})), Y(z(e)));
function xK(e) {
	return e.annotateKey({ settingsSecret: !0 });
}
function SK(e, t) {
	return G(e).pipe(qP({ providerSettingsFormSchema: t?.order === void 0 ? void 0 : { order: t.order } }));
}
var CK = SK({
	setupMode: B(q(["managed", "existing"])).pipe(JP({ providerSettingsForm: { hidden: !0 } })),
	enabled: W.pipe(Y(z(!0)), JP({ providerSettingsForm: { hidden: !0 } })),
	binaryPath: bK("codex").pipe(JP({
		title: "Binary path",
		description: "Path to the Codex binary used by this instance.",
		providerSettingsForm: {
			placeholder: "codex",
			clearWhenEmpty: "omit"
		}
	})),
	homePath: NI.pipe(Y(z("")), JP({
		title: "CODEX_HOME path",
		description: "Custom Codex home and config directory.",
		providerSettingsForm: {
			placeholder: "~/.codex",
			clearWhenEmpty: "omit"
		}
	})),
	shadowHomePath: NI.pipe(Y(z("")), JP({
		title: "Shadow home path",
		description: "Account-specific Codex home. Keeps auth.json separate while sharing state from CODEX_HOME.",
		providerSettingsForm: {
			placeholder: "Path to a separate Codex profile",
			clearWhenEmpty: "omit"
		}
	})),
	launchArgs: NI.pipe(Y(z("")), JP({
		title: "Launch arguments",
		description: "Additional CLI arguments passed to codex app-server on session start."
	})),
	customModels: K(WL).pipe(Y(z([])), JP({ providerSettingsForm: { hidden: !0 } }))
}, { order: [
	"binaryPath",
	"homePath",
	"shadowHomePath",
	"launchArgs"
] }), wK = /^(?:|[1-9]\d{5}|1000000)$/, TK = [
	{
		value: "onReturn",
		label: "When you return"
	},
	{
		value: "beforeCacheExpires",
		label: "Before the cache expires (beta)"
	},
	{
		value: "off",
		label: "Never"
	}
], EK = q(TK.map((e) => e.value)), DK = SF([W, EK]), OK = [{
	value: "default",
	label: "Use default"
}, ...TK], kK = q(OK.map((e) => e.value)), AK = SK({
	enabled: W.pipe(Y(z(!0)), JP({ providerSettingsForm: { hidden: !0 } })),
	binaryPath: bK("claude").pipe(JP({
		title: "Binary path",
		description: "Path to the Claude binary used by this instance.",
		providerSettingsForm: {
			placeholder: "claude",
			clearWhenEmpty: "omit"
		}
	})),
	homePath: NI.pipe(Y(z("")), JP({
		title: "CLAUDE_CONFIG_DIR path",
		description: "Custom Claude home and config directory. Keeps .claude.json and .claude separate.",
		providerSettingsForm: {
			placeholder: "~/.claude",
			clearWhenEmpty: "omit"
		}
	})),
	customModels: K(WL).pipe(Y(z([])), JP({ providerSettingsForm: { hidden: !0 } })),
	launchArgs: U.pipe(Y(z("")), JP({
		title: "Launch arguments",
		description: "Additional CLI arguments passed on session start.",
		providerSettingsForm: {
			placeholder: "e.g. --chrome",
			clearWhenEmpty: "omit"
		}
	})),
	autoCompactWindow: NI.check(BF(wK)).pipe(Y(z("")), JP({
		title: "Auto-compact after",
		description: "Compact after 100,000 to 1,000,000 tokens. Leave empty to use Claude's default.",
		providerSettingsForm: {
			placeholder: "e.g. 300000",
			clearWhenEmpty: "omit"
		}
	})),
	idleCompaction: kK.pipe(Y(z("default")), JP({
		title: "Compact idle threads",
		description: "When to compact an idle thread over 200,000 tokens: after you return, just before its prompt cache expires, or never. Overrides the default in Providers > Advanced.",
		providerSettingsForm: {
			control: "select",
			options: OK,
			clearWhenEmpty: "omit"
		}
	}))
}, { order: [
	"binaryPath",
	"homePath",
	"autoCompactWindow",
	"idleCompaction",
	"launchArgs"
] }), jK = [
	{
		value: "oauth-personal",
		label: "Google account"
	},
	{
		value: "oauth-business",
		label: "Gemini Enterprise"
	},
	{
		value: "gemini-api-key",
		label: "Gemini API key"
	},
	{
		value: "agent-platform",
		label: "Agent Platform (Vertex AI)"
	}
], MK = q(jK.map((e) => e.value)), NK = SK({
	enabled: W.pipe(Y(z(!1)), JP({ providerSettingsForm: { hidden: !0 } })),
	authMethod: MK.pipe(Y(z("oauth-personal")), JP({
		title: "Sign-in method",
		description: "Google accounts use your subscription; API keys and Agent Platform bill usage.",
		providerSettingsForm: {
			control: "select",
			options: jK,
			clearWhenEmpty: "omit"
		}
	})),
	apiKey: gU.pipe(xK, Y(z("")), JP({
		title: "API key",
		description: "Gemini or Vertex AI express key. Stored separately on the host.",
		providerSettingsForm: {
			control: "password",
			placeholder: "Optional",
			clearWhenEmpty: "omit"
		}
	})),
	gcpProject: NI.pipe(Y(z("")), JP({
		title: "GCP project",
		description: "Required for Gemini Enterprise. Agent Platform uses it when no API key is set.",
		providerSettingsForm: {
			placeholder: "my-project-id",
			clearWhenEmpty: "omit"
		}
	})),
	gcpLocation: NI.pipe(Y(z("")), JP({
		title: "GCP location",
		description: "Region for Gemini Enterprise or Agent Platform.",
		providerSettingsForm: {
			placeholder: "us-central1",
			clearWhenEmpty: "omit"
		}
	})),
	binaryPath: NI.pipe(Y(z("")), JP({
		title: "Binary path",
		description: "Custom ACP executable. Leave empty to select automatically.",
		providerSettingsForm: {
			placeholder: "Automatic",
			clearWhenEmpty: "persist"
		}
	})),
	customModels: K(WL).pipe(Y(z([])), JP({ providerSettingsForm: { hidden: !0 } }))
}, { order: [
	"authMethod",
	"apiKey",
	"gcpProject",
	"gcpLocation",
	"binaryPath"
] }), PK = G({
	kind: H("cliproxy"),
	label: V(Z),
	url: Z,
	managementKey: gU.pipe(Y(z("")), xK),
	enabled: W.pipe(Y(z(!0)))
}), FK = q(["openaiCompatible", "anthropic"]), IK = Z.check(X(2048), zF((e) => {
	try {
		let t = new URL(e);
		return (t.protocol === "http:" || t.protocol === "https:") && !t.username && !t.password && !t.search && !t.hash;
	} catch {
		return !1;
	}
})), LK = G({
	kind: FK,
	label: V(Z),
	baseUrl: IK,
	apiKey: gU.pipe(Y(z("")), xK),
	enabled: W.pipe(Y(z(!0)))
}), RK = G({
	id: Z,
	name: Z
});
G({
	id: kL,
	config: V(LK),
	refresh: V(W),
	test: V(W),
	model: V(Z)
}), G({
	models: K(RK),
	testedModel: V(Z)
}), AI()("TextGeneratorError", { detail: U });
var zK = bL.pipe(EF("SecretProviderKind")), BK = Z.check(X(64)), VK = G({
	kind: zK,
	label: Z,
	config: B(fF)
}), HK = G({
	...VK.fields,
	label: BK
}), UK = vF(U, fF), WK = G({
	otlpTracesUrl: NI.pipe(Y(z(""))),
	otlpMetricsUrl: NI.pipe(Y(z(""))),
	otlpLogsUrl: NI.pipe(Y(z("")))
}), GK = q([
	"repo_conventions",
	"conventional_commits",
	"custom"
]), KK = G({
	mode: GK.pipe(Y(z("repo_conventions"))),
	customInstructions: NI.pipe(Y(z(""))),
	followChangeRequestTemplates: W.pipe(Y(z(!0)))
}), qK = SF([KK, NI.pipe(AF(cF(KK), oj({
	decode: (e) => ({
		mode: e.length > 0 ? "custom" : "repo_conventions",
		customInstructions: e,
		followChangeRequestTemplates: !0
	}),
	encode: (e) => e.customInstructions
})))]), JK = q([
	"static",
	"semantic",
	"custom"
]), YK = nS(30), XK = rS(5), ZK = q([
	"balanced",
	"performance",
	"battery-saver"
]), QK = "balanced", $K = q([
	"balanced",
	"performance",
	"battery-saver",
	"custom"
]), eq = G({
	automaticGitFetchInterval: B(yI),
	providerHealthRefreshInterval: B(yI),
	hostPowerMonitorActiveInterval: B(yI),
	hostPowerMonitorIdleInterval: B(yI),
	pauseWhenHostLocked: B(W),
	pauseWhenHostLowPower: B(W),
	pauseWhenClientLowPower: B(W),
	pauseWhenOnBattery: B(W)
}), tq = G({
	schemaVersion: H(1).pipe(Y(z(1))),
	profile: $K.pipe(Y(z(QK))),
	baseProfile: B(ZK),
	overrides: eq.pipe(Y(z({})))
}).pipe(Y(z({}))), nq = q(["turn", "paragraph"]), rq = q([
	"off",
	"on-request",
	"auto"
]), iq = J(tI.check($F({
	minimum: 1,
	maximum: 3650
}))), aq = J(tI.check($F({
	minimum: 0,
	maximum: 3650
}))), oq = q([
	"any-local-files",
	"uncommitted-changes",
	"tracked-changes"
]), sq = G({
	worktreeKeepWhen: oq.pipe(Y(z("uncommitted-changes"))),
	worktreeAfterDays: iq,
	worktreeSettledAfterDays: aq.pipe(Y(z(null))),
	worktreeOnMerge: W,
	worktreeOnDelete: W,
	worktreeUnchanged: W
}), cq = J(SF([G({ mode: H("off") }), G({
	mode: H("custom"),
	rules: sq
})])), lq = q(["work", "code"]), uq = U.pipe(TF(zF((e) => new TextEncoder().encode(e).length < 4e3 || "Agent instructions must be under 4,000 UTF-8 bytes"))), dq = G({ enabled: B(W) }), fq = G({
	agentInstructions: B(uq),
	atumSurfaceMode: B(lq),
	worktreeCleanup: B(cq),
	defaultModelSelection: B(J(RV)),
	defaultRuntimeMode: B(DB),
	defaultThreadEnvMode: B(oV),
	newWorktreesStartFromOrigin: B(W),
	worktreeSubmodules: HI(sV),
	defaultAutoPull: B(W),
	defaultProjectScripts: B(K(GH)),
	enableAgentBrowserAccess: B(W),
	enableAgentDeviceAccess: B(W),
	textGenerationModelSelection: B(RV),
	threadTitleInstructions: B(NI),
	sourceControlWriterModelSelection: B(J(RV)),
	reviewGuideModelSelection: B(J(RV)),
	reviewGuideInstructions: B(NI),
	sourceControlWritingStyle: B(qK),
	removeAgentCreditsOnMerge: B(W),
	branchNamingMode: B(JK),
	branchNamePrefix: B(NI),
	branchNameInstructions: B(NI),
	pullRequestMergeMethod: B(J(JV)),
	sidebarAutoSettleOnMerge: B(W),
	sidebarAutoSettleAfterDays: B(J(bG)),
	sidebarAutoSettleKeepPullRequests: B(W),
	continueThreadsAfterServerUpdate: B(W),
	responseStreamingMode: B(nq),
	speechProjectCustomWords: B(yV),
	providerInstances: B(vF(kL, dq))
}), pq = (e) => yF(e, [vF(U, fF)]);
G({
	databaseBytes: hF,
	reclaimableBytes: hF,
	incrementalVacuumEnabled: W,
	compactCommand: U,
	canReclaim: B(W),
	reclaimFailure: B(U)
}), AI()("DatabaseReclaimError", { reason: U });
var mq = G({
	kind: q([
		"worktree",
		"browser-artifacts",
		"logs"
	]),
	outcome: q([
		"removed",
		"kept",
		"failed"
	]),
	reason: U,
	path: J(U),
	projectPath: J(U).pipe(Y(z(null))),
	threadId: J(QI),
	threadTitle: J(U),
	bytes: J(hF).pipe(Y(z(null))),
	files: J(hF).pipe(Y(z(null)))
});
G({
	trigger: q(["automatic", "manual"]),
	startedAt: U,
	finishedAt: U,
	entries: K(mq),
	counts: G({
		removed: hF,
		kept: hF,
		failed: hF
	}),
	omittedCount: hF,
	bytesFreed: hF.pipe(Y(z(0)))
});
var hq = G({
	worktreeKeepWhen: oq.pipe(Y(z("uncommitted-changes"))),
	worktreeAfterDays: iq.pipe(Y(z(null))),
	worktreeSettledAfterDays: aq.pipe(Y(z(null))),
	worktreeOnMerge: W.pipe(Y(z(!1))),
	worktreeOnDelete: W.pipe(Y(z(!1))),
	worktreeUnchanged: W.pipe(Y(z(!1))),
	browserArtifactsAfterDays: iq.pipe(Y(z(null))),
	logsAfterDays: iq.pipe(Y(z(null)))
}), gq = SF([tI.check(YF(0)), H("unlimited")]), _q = gU.pipe(Y(z(""))), vq = G({
	openai: _q,
	xai: _q,
	openrouter: _q
}), yq = aF(G({
	agentInstructions: uq.pipe(Y(z(""))),
	favorites: J(pK).pipe(Y(z(null))),
	providerModelPreferences: J(mK).pipe(Y(z(null))),
	worktreeCleanup: cq.pipe(Y(z(null))),
	storageCleanup: hq.pipe(Y(z(aF(hq)({})))),
	worktreesDirectory: NI.pipe(Y(z(""))),
	fastWorktreeCheckout: W.pipe(Y(z(!1))),
	previousWorktreesDirectories: K(NI).pipe(Y(z([]))),
	responseStreamingMode: nq.pipe(Y(z("paragraph"))),
	agentFeedback: G({ mode: rq.pipe(PF(z("off"))) }).pipe(Y(z({ mode: "off" }))),
	enableProviderUpdateChecks: W.pipe(Y(z(!0))),
	continueThreadsAfterServerUpdate: W.pipe(Y(z(!0))),
	keepAwakeWhileAgentsWork: W.pipe(Y(z(!0))),
	requireConnectDeviceApproval: W.pipe(Y(z(!0))),
	enableAgentBrowserAccess: W.pipe(Y(z(!0))),
	enablePreviewTunnel: W.pipe(Y(z(!0))),
	cloudSpeechCredentials: vq.pipe(Y(z({
		openai: "",
		xai: "",
		openrouter: ""
	}))),
	speechModelId: U.pipe(Y(z("handy-computer/parakeet-unified-en-0.6b-gguf"))),
	speechAcceleration: bV.pipe(Y(z("auto"))),
	speechModelUnloadTimeout: xV.pipe(Y(z("min_15"))),
	speechProjectCustomWords: yV.pipe(Y(z([]))),
	speechPostProcessingModelSelection: J(RV).pipe(Y(z(null))),
	projectAgentBrowserAccessOverrides: vF($I, W).pipe(Y(z({}))),
	defaultAutoPull: W.pipe(Y(z(!1))),
	defaultProjectScripts: K(GH).pipe(Y(z([]))),
	projectScriptOverrides: vF($I, J(K(GH))).pipe(Y(z({}))),
	projectAutoPullOverrides: vF($I, W).pipe(Y(z({}))),
	defaultModelSelection: J(RV).pipe(Y(z(null))),
	fallbackModelSelection: J(RV).pipe(Y(z(null))),
	providerFallbackOrder: K(kL).pipe(Y(z([]))),
	atumSurfaceMode: lq.pipe(Y(z("work"))),
	defaultRuntimeMode: DB.pipe(Y(z(OB))),
	projectSettingsOverrides: vF($I, pq(fq)).pipe(Y(z({}))),
	projectSettingsFolded: W.pipe(Y(z(!1))),
	enableAgentDeviceAccess: W.pipe(Y(z(!1))),
	enableDeviceSupport: W.pipe(Y(z(!1))),
	deviceOnboardingCompleted: W.pipe(Y(z(!1))),
	deviceHosts: wU.pipe(Y(z([]))),
	easDeviceHosts: TU.pipe(Y(z([]))),
	simlockDeviceHosts: EU.pipe(Y(z([]))),
	simlockDeviceHostsEnabled: W.pipe(Y(z(!1))),
	sidebarAutoSettleAfterDays: J(bG).pipe(Y(z(xG))),
	compactIdleThreads: DK.pipe(Y(z(!1))),
	idleCompaction: B(EK),
	snoozeLimitedThreads: W.pipe(Y(z(!1))),
	autoResumeLimitedThreads: W.pipe(Y(z(!1))),
	snoozePresets: wG.pipe(Y(z(TG))),
	hiddenThreadTags: K(fF).pipe(AF(K(U), oj({
		decode: (e) => e.filter((e) => typeof e == "string"),
		encode: (e) => e
	})), Y(z([]))),
	hideTaggedThreads: W.pipe(Y(z(!1))),
	guestSharingEnabled: W.pipe(Y(z(!1))),
	linkedEnvironmentsEnabled: W.pipe(Y(z(!1))),
	workflowsEnabled: W.pipe(Y(z(!1))),
	promptSuggestionsEnabled: W.pipe(Y(z(!1))),
	sidebarAutoSettleKeepPullRequests: W.pipe(Y(z(!1))),
	sidebarAutoSettleOnMerge: W.pipe(Y(z(!0))),
	backgroundActivity: tq,
	automaticGitFetchInterval: yI.pipe(Y(z(iS(YK)))),
	providerHealthRefreshInterval: yI.pipe(Y(z(iS(XK)))),
	backgroundActivityProfile: ZK.pipe(Y(z(QK))),
	defaultTheme: XG.pipe(Y(z(""))),
	defaultThemeSetAt: U.check(X(64)).pipe(Y(z(""))),
	defaultAppearance: ZG.pipe(Y(z(""))),
	defaultAppearanceSetAt: U.check(X(64)).pipe(Y(z(""))),
	environmentIcon: UI(iV).pipe(Y(z(null))),
	defaultThreadEnvMode: WI(oV),
	newWorktreesStartFromOrigin: W.pipe(Y(z(!0))),
	worktreeSubmodules: UI(sV).pipe(Y(z(null))),
	addProjectBaseDirectory: NI.pipe(Y(z(""))),
	ghqCloneLayout: W.pipe(Y(z(!1))),
	textGenerationModelSelection: RV.pipe(Y(z({
		instanceId: kL.make("codex"),
		model: tR,
		options: [{
			id: "reasoningEffort",
			value: "low"
		}]
	}))),
	threadTitleInstructions: NI.pipe(Y(z(""))),
	branchNamingMode: JK.pipe(Y(z("static"))),
	branchNamePrefix: NI.pipe(Y(z("t3"))),
	branchNameInstructions: NI.pipe(Y(z(""))),
	removeAgentCreditsOnMerge: W.pipe(Y(z(!1))),
	sourceControlWritingStyle: qK.pipe(Y(z({}))),
	sourceControlWriterModelSelection: J(RV).pipe(Y(z(null))),
	reviewGuidesEnabled: W.pipe(Y(z(!1))),
	reviewGuideModelSelection: J(RV).pipe(Y(z(null))),
	reviewGuideInstructions: NI.pipe(Y(z(""))),
	pullRequestMergeMethod: J(JV).pipe(Y(z(null))),
	providerInstances: vF(kL, NL).pipe(Y(z({}))),
	observability: WK.pipe(Y(z({}))),
	sourceControlHosts: vF(U, UK).pipe(Y(z({}))),
	offeredSourceControlProviders: vF(U, W).pipe(Y(z({}))),
	usageLimitSources: vF(tW, PK).pipe(Y(z({}))),
	textGenerators: vF(kL, LK).pipe(Y(z({}))),
	secretProviders: vF(xL, VK).pipe(Y(z({}))),
	usageHistoryRetentionDays: gq.pipe(Y(z(92))),
	usagePriceOverrides: vF(Z, yK).pipe(Y(z({}))),
	usageModelAliases: vF(Z, Z).pipe(Y(z({}))),
	usageModelFilter: HI(fW)
}))({});
new Set([
	"cursor",
	"grok",
	"fx",
	"kiro",
	"muse",
	"pi",
	"opencode",
	"antigravity"
].map((e) => OL.make(e))), new Set(["codex", "claudeAgent"].map((e) => kL.make(e))), rF(AK);
var bq = q([
	"normalize",
	"check-exists",
	"create-provider-instance",
	"read-file",
	"read-provider-history",
	"read-project-settings",
	"read-secret",
	"remove-secret",
	"remove-stale-secret",
	"write-secret",
	"write-secret-provider",
	"write-file",
	"prepare-directory",
	"write-managed-setting",
	"use-disallowed-provider"
]);
AI()("ServerSettingsError", {
	settingsPath: U,
	operation: bq,
	providerInstanceId: V(U),
	environmentVariable: V(U),
	managedSetting: V(U),
	managedBy: V(U),
	providerLabel: V(U),
	cause: V(uI())
}), {
	...yq,
	..._K
};
var xq = G({
	instanceId: B(kL),
	model: B(Z),
	options: B(BL)
});
G({
	agentInstructions: B(uq),
	setModelFavorites: B(K(G({
		...fK.fields,
		favorite: W
	}))),
	setModelsHidden: B(K(G({
		...fK.fields,
		hidden: W
	}))),
	setProviderModelOrder: B(G({
		provider: kL,
		modelOrder: K(NI)
	})),
	favorites: B(pK),
	providerModelPreferences: B(mK),
	migrateModelPreferences: B(G({
		favorites: B(pK),
		providerModelPreferences: B(mK)
	})),
	worktreeCleanup: B(J(SF([G({ mode: H("off") }), G({
		mode: H("custom"),
		rules: G({
			worktreeKeepWhen: B(oq),
			worktreeAfterDays: B(iq),
			worktreeSettledAfterDays: B(aq),
			worktreeOnMerge: B(W),
			worktreeOnDelete: B(W),
			worktreeUnchanged: B(W)
		})
	})]))),
	storageCleanup: B(G({
		worktreeKeepWhen: B(oq),
		worktreeAfterDays: B(iq),
		worktreeSettledAfterDays: B(aq),
		worktreeOnMerge: B(W),
		worktreeOnDelete: B(W),
		worktreeUnchanged: B(W),
		browserArtifactsAfterDays: B(iq),
		logsAfterDays: B(iq)
	})),
	worktreesDirectory: B(NI),
	fastWorktreeCheckout: B(W),
	responseStreamingMode: B(nq),
	agentFeedback: B(G({ mode: rq })),
	enableProviderUpdateChecks: B(W),
	continueThreadsAfterServerUpdate: B(W),
	keepAwakeWhileAgentsWork: B(W),
	requireConnectDeviceApproval: B(W),
	enableAgentBrowserAccess: B(W),
	enablePreviewTunnel: B(W),
	cloudSpeechCredentials: B(G({
		openai: B(gU),
		xai: B(gU),
		openrouter: B(gU)
	})),
	speechModelId: B(U),
	speechAcceleration: B(bV),
	speechModelUnloadTimeout: B(xV),
	speechProjectCustomWords: B(yV),
	speechPostProcessingModelSelection: B(J(RV)),
	projectAgentBrowserAccessOverrides: B(vF($I, J(W))),
	defaultAutoPull: B(W),
	defaultProjectScripts: B(K(GH)),
	projectScriptOverrides: B(vF($I, J(K(GH)))),
	projectAutoPullOverrides: B(vF($I, J(W))),
	defaultModelSelection: B(J(RV)),
	providerFallbackOrder: B(K(kL)),
	atumSurfaceMode: B(lq),
	defaultRuntimeMode: B(DB),
	fallbackModelSelection: B(J(RV)),
	projectSettingsOverrides: B(vF($I, J(pq(G({
		...fq.fields,
		sourceControlWritingStyle: B(KK)
	}))))),
	enableAgentDeviceAccess: B(W),
	enableDeviceSupport: B(W),
	deviceOnboardingCompleted: B(W),
	deviceHosts: B(wU),
	easDeviceHosts: B(TU),
	simlockDeviceHosts: B(EU),
	simlockDeviceHostsEnabled: B(W),
	sidebarAutoSettleAfterDays: B(J(bG)),
	compactIdleThreads: B(DK),
	idleCompaction: B(EK),
	sidebarAutoSettleKeepPullRequests: B(W),
	sidebarAutoSettleOnMerge: B(W),
	autoResumeLimitedThreads: B(W),
	snoozeLimitedThreads: B(W),
	snoozePresets: B(wG),
	hiddenThreadTags: B(K(U)),
	hideTaggedThreads: B(W),
	guestSharingEnabled: B(W),
	linkedEnvironmentsEnabled: B(W),
	workflowsEnabled: B(W),
	promptSuggestionsEnabled: B(W),
	backgroundActivity: B(G({
		schemaVersion: B(H(1)),
		profile: B($K),
		baseProfile: B(ZK),
		overrides: B(eq)
	})),
	automaticGitFetchInterval: B(yI),
	providerHealthRefreshInterval: B(yI),
	backgroundActivityProfile: B(ZK),
	defaultTheme: B(XG),
	defaultThemeSetAt: B(U.check(X(64))),
	defaultAppearance: B(ZG),
	defaultAppearanceSetAt: B(U.check(X(64))),
	environmentIcon: B(J(iV)),
	defaultThreadEnvMode: B(J(oV)),
	newWorktreesStartFromOrigin: B(W),
	worktreeSubmodules: B(J(sV)),
	addProjectBaseDirectory: B(NI),
	ghqCloneLayout: B(W),
	textGenerationModelSelection: B(xq),
	threadTitleInstructions: B(NI),
	branchNamingMode: B(JK),
	branchNamePrefix: B(NI),
	branchNameInstructions: B(NI),
	removeAgentCreditsOnMerge: B(W),
	sourceControlWritingStyle: B(G({
		mode: B(GK),
		customInstructions: B(NI),
		followChangeRequestTemplates: B(W)
	})),
	sourceControlWriterModelSelection: B(J(RV)),
	reviewGuidesEnabled: B(W),
	reviewGuideModelSelection: B(J(RV)),
	reviewGuideInstructions: B(NI),
	pullRequestMergeMethod: B(J(JV)),
	observability: B(G({
		otlpTracesUrl: B(NI),
		otlpMetricsUrl: B(NI),
		otlpLogsUrl: B(NI)
	})),
	sourceControlHosts: B(vF(U, UK)),
	offeredSourceControlProviders: B(vF(U, W)),
	providerInstances: B(vF(kL, NL)),
	usageLimitSources: B(vF(tW, J(PK))),
	textGenerators: B(vF(kL, J(LK))),
	secretProviders: B(vF(xL, J(HK))),
	usageHistoryRetentionDays: B(gq),
	usagePriceOverrides: B(vF(Z, J(yK))),
	usageModelAliases: B(vF(Z, J(Z)))
}).mapFields(RP([
	"defaultTheme",
	"defaultThemeSetAt",
	"defaultAppearance",
	"defaultAppearanceSetAt"
])), G({
	notificationMode: B(GG),
	inAppNotificationsEnabled: B(W),
	diffColorScheme: B(sK),
	chatWidth: B(cK),
	effortDisplay: B(lK),
	loadBalancingEnabled: B(W),
	loadBalancingWeights: B(oK),
	appearanceContrast: B(OG),
	panelAnimationDurationMs: B(AG),
	browserDefaultViewport: B(JW),
	browserDefaultZoomFactor: B(XW),
	browserDefaultAppearance: B(ZW),
	browserRecordingFrameRate: B(rG),
	browserRecordingShowKeyPresses: B(W),
	browserRecordingShowMousePresses: B(W),
	browserLinkTarget: B($G),
	browserSearchEngine: B(rK),
	browserCustomSearchUrl: B(aK),
	browserAutoShowFloatingPreview: B(W),
	browserProfiles: B(K(mU)),
	browserDefaultProfileId: B(pU),
	confirmQuit: B(KG),
	confirmThreadArchive: B(W),
	confirmTerminalClose: B(W),
	confirmThreadDelete: B(W),
	confirmThreadUnpin: B(W),
	diffFilesCollapsed: B(W),
	diffIgnoreWhitespace: B(W),
	diffLayout: B(fG),
	environmentIdentificationMode: B(LG),
	glassOpacity: B(EG),
	onboardingCompletedAt: B(J(U)),
	fontSizeInterface: B(MG),
	fontSizePrompt: B(NG),
	fontSizeCode: B(PG),
	fontSizeTerminal: B(FG),
	fontFamilyCode: B(YG),
	fontFamilyComposer: B(YG),
	fontFamilySans: B(YG),
	fontFamilyTerminal: B(YG),
	fontSmoothing: B(W),
	persistComposerContextStrip: B(W),
	favorites: B(pK),
	providerModelPreferences: B(mK),
	pullRequestMergeMethodOverrides: B(vF(Z, JV)),
	pullRequestLinksOpenInApp: B(W),
	composerRichTextEnabled: B(W),
	sendShortcut: B(q([
		"enter",
		"mod-enter-multiline",
		"mod-enter"
	])),
	followUpBehavior: B(q(["queue", "steer"])),
	sideThreadOpenTarget: B(tK),
	proactivePanelsEnabled: B(W),
	showSkillsInSlashMenu: B(W),
	boringSidebarEnabled: B(W),
	boringSidebarMultilineRows: B(W),
	toolCallVisibility: B(uK),
	screenReaderAnnouncements: B(dK),
	screenReaderWindowTitle: B(W),
	threadDetailsUsageEnabled: B(W),
	threadDetailsItems: B(vF(U, W)),
	sidebarWorkingShelfEnabled: B(W),
	sidebarProjectGroupingMode: B(vG),
	sidebarProjectGroupingOverrides: B(vF(Z, vG)),
	sidebarProjectSortOrder: B(mG),
	sidebarThreadSortOrder: B(gG),
	timestampFormat: B(uG),
	voiceMicrophone: B(U),
	voiceMicrophones: B(K(gK)),
	voiceShortcutMode: B(hK),
	speechLanguage: B(SV),
	speechTranslateToEnglish: B(W),
	speechCustomWords: B(yV),
	speechSilenceFiltering: B(W),
	speechStreaming: B(W),
	speechRemoveFillerWords: B(W),
	speechPostProcessingPrompt: B(NV),
	speechCorrectionWord: B(PV),
	language: B(U),
	snapShotEnabled: B(W),
	snapShotIncludeAccessibility: B(W),
	snapShotShortcut: B(VG),
	snapShotPlaySound: B(W),
	snapShotSound: B(HG),
	snapShotFlash: B(W),
	snapShotAnimations: B(W),
	wordWrap: B(W),
	mathRenderingEnabled: B(W)
});
// ../shared/src/keybindingMatching.ts
function Sq(e) {
	return /mac|iphone|ipad|ipod/i.test(e);
}
// ../../node_modules/.pnpm/clsx@2.1.1/node_modules/clsx/dist/clsx.mjs
function Cq(e) {
	var t, n, r = "";
	if (typeof e == "string" || typeof e == "number") r += e;
	else if (typeof e == "object") {
		if (Array.isArray(e)) {
			var i = e.length;
			for (t = 0; t < i; t++) e[t] && (n = Cq(e[t])) && (r && (r += " "), r += n);
		} else for (n in e) e[n] && (r && (r += " "), r += n);
	}
	return r;
}
function wq() {
	for (var e, t, n = 0, r = "", i = arguments.length; n < i; n++) (e = arguments[n]) && (t = Cq(e)) && (r && (r += " "), r += t);
	return r;
}
// ../../node_modules/.pnpm/class-variance-authority@0.7.1/node_modules/class-variance-authority/dist/index.mjs
var Tq = (e) => typeof e == "boolean" ? `${e}` : e === 0 ? "0" : e, Eq = wq, Dq = (e, t) => (n) => {
	if (t?.variants == null) return Eq(e, n?.class, n?.className);
	let { variants: r, defaultVariants: i } = t, a = Object.keys(r).map((e) => {
		let t = n?.[e], a = i?.[e];
		if (t === null) return null;
		let o = Tq(t) || Tq(a);
		return r[e][o];
	}), o = n && Object.entries(n).reduce((e, t) => {
		let [n, r] = t;
		return r === void 0 || (e[n] = r), e;
	}, {});
	return Eq(e, a, t?.compoundVariants?.reduce((e, t) => {
		let { class: n, className: r, ...a } = t;
		return Object.entries(a).every((e) => {
			let [t, n] = e;
			return Array.isArray(n) ? n.includes({
				...i,
				...o
			}[t]) : {
				...i,
				...o
			}[t] === n;
		}) ? [
			...e,
			n,
			r
		] : e;
	}, []), n?.class, n?.className);
}, Oq = (e, t) => {
	let n = Array(e.length + t.length);
	for (let t = 0; t < e.length; t++) n[t] = e[t];
	for (let r = 0; r < t.length; r++) n[e.length + r] = t[r];
	return n;
}, kq = (e, t) => ({
	classGroupId: e,
	validator: t
}), Aq = (e = /* @__PURE__ */ new Map(), t = null, n) => ({
	nextPart: e,
	validators: t,
	classGroupId: n
}), jq = "-", Mq = [], Nq = "arbitrary..", Pq = (e) => {
	let t = Lq(e), { conflictingClassGroups: n, conflictingClassGroupModifiers: r } = e;
	return {
		getClassGroupId: (e) => {
			if (e.startsWith("[") && e.endsWith("]")) return Iq(e);
			let n = e.split(jq);
			return Fq(n, +(n[0] === "" && n.length > 1), t);
		},
		getConflictingClassGroupIds: (e, t) => {
			if (t) {
				let t = r[e], i = n[e];
				return t ? i ? Oq(i, t) : t : i || Mq;
			}
			return n[e] || Mq;
		}
	};
}, Fq = (e, t, n) => {
	if (e.length - t === 0) return n.classGroupId;
	let r = e[t], i = n.nextPart.get(r);
	if (i) {
		let n = Fq(e, t + 1, i);
		if (n) return n;
	}
	let a = n.validators;
	if (a === null) return;
	let o = t === 0 ? e.join(jq) : e.slice(t).join(jq), s = a.length;
	for (let e = 0; e < s; e++) {
		let t = a[e];
		if (t.validator(o)) return t.classGroupId;
	}
}, Iq = (e) => e.slice(1, -1).indexOf(":") === -1 ? void 0 : (() => {
	let t = e.slice(1, -1), n = t.indexOf(":"), r = t.slice(0, n);
	return r ? Nq + r : void 0;
})(), Lq = (e) => {
	let { theme: t, classGroups: n } = e;
	return Rq(n, t);
}, Rq = (e, t) => {
	let n = Aq();
	for (let r in e) {
		let i = e[r];
		zq(i, n, r, t);
	}
	return n;
}, zq = (e, t, n, r) => {
	let i = e.length;
	for (let a = 0; a < i; a++) {
		let i = e[a];
		Bq(i, t, n, r);
	}
}, Bq = (e, t, n, r) => {
	typeof e == "string" ? Vq(e, t, n) : typeof e == "function" ? Hq(e, t, n, r) : Uq(e, t, n, r);
}, Vq = (e, t, n) => {
	let r = e === "" ? t : Wq(t, e);
	r.classGroupId = n;
}, Hq = (e, t, n, r) => {
	Gq(e) ? zq(e(r), t, n, r) : (t.validators === null && (t.validators = []), t.validators.push(kq(n, e)));
}, Uq = (e, t, n, r) => {
	let i = Object.entries(e), a = i.length;
	for (let e = 0; e < a; e++) {
		let [a, o] = i[e];
		zq(o, Wq(t, a), n, r);
	}
}, Wq = (e, t) => {
	let n = e, r = t.split(jq), i = r.length;
	for (let e = 0; e < i; e++) {
		let t = r[e], i = n.nextPart.get(t);
		i || (i = Aq(), n.nextPart.set(t, i)), n = i;
	}
	return n;
}, Gq = (e) => "isThemeGetter" in e && e.isThemeGetter === !0, Kq = (e) => {
	if (e < 1) return {
		get: () => void 0,
		set: () => {}
	};
	let t = 0, n = Object.create(null), r = Object.create(null), i = (i, a) => {
		n[i] = a, t++, t > e && (t = 0, r = n, n = Object.create(null));
	};
	return {
		get(e) {
			let t = n[e];
			if (t !== void 0) return t;
			if ((t = r[e]) !== void 0) return i(e, t), t;
		},
		set(e, t) {
			e in n ? n[e] = t : i(e, t);
		}
	};
}, qq = "!", Jq = ":", Yq = [], Xq = (e, t, n, r, i) => ({
	modifiers: e,
	hasImportantModifier: t,
	baseClassName: n,
	maybePostfixModifierPosition: r,
	isExternal: i
}), Zq = (e) => {
	let { prefix: t, experimentalParseClassName: n } = e, r = (e) => {
		let t = [], n = 0, r = 0, i = 0, a, o = e.length;
		for (let s = 0; s < o; s++) {
			let o = e[s];
			if (n === 0 && r === 0) {
				if (o === Jq) {
					t.push(e.slice(i, s)), i = s + 1;
					continue;
				}
				if (o === "/") {
					a = s;
					continue;
				}
			}
			o === "[" ? n++ : o === "]" ? n-- : o === "(" ? r++ : o === ")" && r--;
		}
		let s = t.length === 0 ? e : e.slice(i), c = s, l = !1;
		s.endsWith(qq) ? (c = s.slice(0, -1), l = !0) : s.startsWith(qq) && (c = s.slice(1), l = !0);
		let u = a && a > i ? a - i : void 0;
		return Xq(t, l, c, u);
	};
	if (t) {
		let e = t + Jq, n = r;
		r = (t) => t.startsWith(e) ? n(t.slice(e.length)) : Xq(Yq, !1, t, void 0, !0);
	}
	if (n) {
		let e = r;
		r = (t) => n({
			className: t,
			parseClassName: e
		});
	}
	return r;
}, Qq = (e) => {
	let t = /* @__PURE__ */ new Map();
	return e.orderSensitiveModifiers.forEach((e, n) => {
		t.set(e, 1e6 + n);
	}), (e) => {
		let n = [], r = [];
		for (let i = 0; i < e.length; i++) {
			let a = e[i], o = a[0] === "[", s = t.has(a);
			o || s ? (r.length > 0 && (r.sort(), n.push(...r), r = []), n.push(a)) : r.push(a);
		}
		return r.length > 0 && (r.sort(), n.push(...r)), n;
	};
}, $q = (e) => ({
	cache: Kq(e.cacheSize),
	parseClassName: Zq(e),
	sortModifiers: Qq(e),
	postfixLookupClassGroupIds: eJ(e),
	...Pq(e)
}), eJ = (e) => {
	let t = Object.create(null), n = e.postfixLookupClassGroups;
	if (n) for (let e = 0; e < n.length; e++) t[n[e]] = !0;
	return t;
}, tJ = /\s+/, nJ = (e, t) => {
	let { parseClassName: n, getClassGroupId: r, getConflictingClassGroupIds: i, sortModifiers: a, postfixLookupClassGroupIds: o } = t, s = [], c = e.trim().split(tJ), l = "";
	for (let e = c.length - 1; e >= 0; --e) {
		let t = c[e], { isExternal: u, modifiers: d, hasImportantModifier: f, baseClassName: p, maybePostfixModifierPosition: m } = n(t);
		if (u) {
			l = t + (l.length > 0 ? " " + l : l);
			continue;
		}
		let h = !!m, g;
		if (h) {
			g = r(p.substring(0, m));
			let e = g && o[g] ? r(p) : void 0;
			e && e !== g && (g = e, h = !1);
		} else g = r(p);
		if (!g) {
			if (!h || (g = r(p), !g)) {
				l = t + (l.length > 0 ? " " + l : l);
				continue;
			}
			h = !1;
		}
		let _ = d.length === 0 ? "" : d.length === 1 ? d[0] : a(d).join(":"), v = f ? _ + qq : _, y = v + g;
		if (s.indexOf(y) > -1) continue;
		s.push(y);
		let b = i(g, h);
		for (let e = 0; e < b.length; ++e) {
			let t = b[e];
			s.push(v + t);
		}
		l = t + (l.length > 0 ? " " + l : l);
	}
	return l;
}, rJ = (...e) => {
	let t = 0, n, r, i = "";
	for (; t < e.length;) (n = e[t++]) && (r = iJ(n)) && (i && (i += " "), i += r);
	return i;
}, iJ = (e) => {
	if (typeof e == "string") return e;
	let t, n = "";
	for (let r = 0; r < e.length; r++) e[r] && (t = iJ(e[r])) && (n && (n += " "), n += t);
	return n;
}, aJ = (e, ...t) => {
	let n, r, i, a, o = (o) => (n = $q(t.reduce((e, t) => t(e), e())), r = n.cache.get, i = n.cache.set, a = s, s(o)), s = (e) => {
		let t = r(e);
		if (t) return t;
		let a = nJ(e, n);
		return i(e, a), a;
	};
	return a = o, (...e) => a(rJ(...e));
}, oJ = [], sJ = (e) => {
	let t = (t) => t[e] || oJ;
	return t.isThemeGetter = !0, t;
}, cJ = /^\[(?:(\w[\w-]*):)?(.+)\]$/i, lJ = /^\((?:(\w[\w-]*):)?(.+)\)$/i, uJ = /^\d+(?:\.\d+)?\/\d+(?:\.\d+)?$/, dJ = /^(\d+(\.\d+)?)?(xs|sm|md|lg|xl)$/, fJ = /\d+(%|px|r?em|[sdl]?v([hwib]|min|max)|pt|pc|in|cm|mm|cap|ch|ex|r?lh|cq(w|h|i|b|min|max))|\b(calc|min|max|clamp)\(.+\)|^0$/, pJ = /^(rgba?|hsla?|hwb|(ok)?(lab|lch)|color-mix)\(.+\)$/, mJ = /^(inset_)?-?((\d+)?\.?(\d+)[a-z]+|0)_-?((\d+)?\.?(\d+)[a-z]+|0)/, hJ = /^(url|image|image-set|cross-fade|element|(repeating-)?(linear|radial|conic)-gradient)\(.+\)$/, gJ = (e) => uJ.test(e), _J = (e) => !!e && !Number.isNaN(Number(e)), vJ = (e) => !!e && Number.isInteger(Number(e)), yJ = (e) => e.endsWith("%") && _J(e.slice(0, -1)), bJ = (e) => dJ.test(e), xJ = () => !0, SJ = (e) => fJ.test(e) && !pJ.test(e), CJ = () => !1, wJ = (e) => mJ.test(e), TJ = (e) => hJ.test(e), EJ = (e) => !Q(e) && !$(e), DJ = (e) => e.startsWith("@container") && (e[10] === "/" && e[11] !== void 0 || e[11] === "s" && e[16] !== void 0 && e.startsWith("-size/", 10) || e[11] === "n" && e[18] !== void 0 && e.startsWith("-normal/", 10)), OJ = (e) => UJ(e, qJ, CJ), Q = (e) => cJ.test(e), kJ = (e) => UJ(e, JJ, SJ), AJ = (e) => UJ(e, YJ, _J), jJ = (e) => UJ(e, ZJ, xJ), MJ = (e) => UJ(e, XJ, CJ), NJ = (e) => UJ(e, GJ, CJ), PJ = (e) => UJ(e, KJ, TJ), FJ = (e) => UJ(e, QJ, wJ), $ = (e) => lJ.test(e), IJ = (e) => WJ(e, JJ), LJ = (e) => WJ(e, XJ), RJ = (e) => WJ(e, GJ), zJ = (e) => WJ(e, qJ), BJ = (e) => WJ(e, KJ), VJ = (e) => WJ(e, QJ, !0), HJ = (e) => WJ(e, ZJ, !0), UJ = (e, t, n) => {
	let r = cJ.exec(e);
	return r ? r[1] ? t(r[1]) : n(r[2]) : !1;
}, WJ = (e, t, n = !1) => {
	let r = lJ.exec(e);
	return r ? r[1] ? t(r[1]) : n : !1;
}, GJ = (e) => e === "position" || e === "percentage", KJ = (e) => e === "image" || e === "url", qJ = (e) => e === "length" || e === "size" || e === "bg-size", JJ = (e) => e === "length", YJ = (e) => e === "number", XJ = (e) => e === "family-name", ZJ = (e) => e === "number" || e === "weight", QJ = (e) => e === "shadow", $J = () => {
	let e = sJ("color"), t = sJ("font"), n = sJ("text"), r = sJ("font-weight"), i = sJ("tracking"), a = sJ("leading"), o = sJ("breakpoint"), s = sJ("container"), c = sJ("spacing"), l = sJ("radius"), u = sJ("shadow"), d = sJ("inset-shadow"), f = sJ("text-shadow"), p = sJ("drop-shadow"), m = sJ("blur"), h = sJ("perspective"), g = sJ("aspect"), _ = sJ("ease"), v = sJ("animate"), y = () => [
		"auto",
		"avoid",
		"all",
		"avoid-page",
		"page",
		"left",
		"right",
		"column"
	], b = () => [
		"center",
		"top",
		"bottom",
		"left",
		"right",
		"top-left",
		"left-top",
		"top-right",
		"right-top",
		"bottom-right",
		"right-bottom",
		"bottom-left",
		"left-bottom"
	], x = () => [
		...b(),
		$,
		Q
	], S = () => [
		"auto",
		"hidden",
		"clip",
		"visible",
		"scroll"
	], C = () => [
		"auto",
		"contain",
		"none"
	], w = () => [
		$,
		Q,
		c
	], T = () => [
		gJ,
		"full",
		"auto",
		...w()
	], E = () => [
		vJ,
		"none",
		"subgrid",
		$,
		Q
	], D = () => [
		"auto",
		{ span: [
			"full",
			vJ,
			$,
			Q
		] },
		vJ,
		$,
		Q
	], O = () => [
		vJ,
		"auto",
		$,
		Q
	], k = () => [
		"auto",
		"min",
		"max",
		"fr",
		$,
		Q
	], ee = () => [
		"start",
		"end",
		"center",
		"between",
		"around",
		"evenly",
		"stretch",
		"baseline",
		"center-safe",
		"end-safe"
	], A = () => [
		"start",
		"end",
		"center",
		"stretch",
		"center-safe",
		"end-safe"
	], j = () => ["auto", ...w()], M = () => [
		gJ,
		"auto",
		"full",
		"dvw",
		"dvh",
		"lvw",
		"lvh",
		"svw",
		"svh",
		"min",
		"max",
		"fit",
		...w()
	], te = () => [
		gJ,
		"screen",
		"full",
		"dvw",
		"lvw",
		"svw",
		"min",
		"max",
		"fit",
		...w()
	], N = () => [
		gJ,
		"screen",
		"full",
		"lh",
		"dvh",
		"lvh",
		"svh",
		"min",
		"max",
		"fit",
		...w()
	], P = () => [
		e,
		$,
		Q
	], ne = () => [
		...b(),
		RJ,
		NJ,
		{ position: [$, Q] }
	], re = () => ["no-repeat", { repeat: [
		"",
		"x",
		"y",
		"space",
		"round"
	] }], ie = () => [
		"auto",
		"cover",
		"contain",
		zJ,
		OJ,
		{ size: [$, Q] }
	], ae = () => [
		yJ,
		IJ,
		kJ
	], oe = () => [
		"",
		"none",
		"full",
		l,
		$,
		Q
	], F = () => [
		"",
		_J,
		IJ,
		kJ
	], se = () => [
		"solid",
		"dashed",
		"dotted",
		"double"
	], ce = () => [
		"normal",
		"multiply",
		"screen",
		"overlay",
		"darken",
		"lighten",
		"color-dodge",
		"color-burn",
		"hard-light",
		"soft-light",
		"difference",
		"exclusion",
		"hue",
		"saturation",
		"color",
		"luminosity"
	], le = () => [
		_J,
		yJ,
		RJ,
		NJ
	], ue = () => [
		"",
		"none",
		m,
		$,
		Q
	], de = () => [
		"none",
		_J,
		$,
		Q
	], fe = () => [
		"none",
		_J,
		$,
		Q
	], pe = () => [
		_J,
		$,
		Q
	], me = () => [
		gJ,
		"full",
		...w()
	];
	return {
		cacheSize: 500,
		theme: {
			animate: [
				"spin",
				"ping",
				"pulse",
				"bounce"
			],
			aspect: ["video"],
			blur: [bJ],
			breakpoint: [bJ],
			color: [xJ],
			container: [bJ],
			"drop-shadow": [bJ],
			ease: [
				"in",
				"out",
				"in-out"
			],
			font: [EJ],
			"font-weight": [
				"thin",
				"extralight",
				"light",
				"normal",
				"medium",
				"semibold",
				"bold",
				"extrabold",
				"black"
			],
			"inset-shadow": [bJ],
			leading: [
				"none",
				"tight",
				"snug",
				"normal",
				"relaxed",
				"loose"
			],
			perspective: [
				"dramatic",
				"near",
				"normal",
				"midrange",
				"distant",
				"none"
			],
			radius: [bJ],
			shadow: [bJ],
			spacing: ["px", _J],
			text: [bJ],
			"text-shadow": [bJ],
			tracking: [
				"tighter",
				"tight",
				"normal",
				"wide",
				"wider",
				"widest"
			]
		},
		classGroups: {
			aspect: [{ aspect: [
				"auto",
				"square",
				gJ,
				Q,
				$,
				g
			] }],
			container: ["container"],
			"container-type": [{ "@container": [
				"",
				"normal",
				"size",
				$,
				Q
			] }],
			"container-named": [DJ],
			columns: [{ columns: [
				_J,
				Q,
				$,
				s
			] }],
			"break-after": [{ "break-after": y() }],
			"break-before": [{ "break-before": y() }],
			"break-inside": [{ "break-inside": [
				"auto",
				"avoid",
				"avoid-page",
				"avoid-column"
			] }],
			"box-decoration": [{ "box-decoration": ["slice", "clone"] }],
			box: [{ box: ["border", "content"] }],
			display: [
				"block",
				"inline-block",
				"inline",
				"flex",
				"inline-flex",
				"table",
				"inline-table",
				"table-caption",
				"table-cell",
				"table-column",
				"table-column-group",
				"table-footer-group",
				"table-header-group",
				"table-row-group",
				"table-row",
				"flow-root",
				"grid",
				"inline-grid",
				"contents",
				"list-item",
				"hidden"
			],
			sr: ["sr-only", "not-sr-only"],
			float: [{ float: [
				"right",
				"left",
				"none",
				"start",
				"end"
			] }],
			clear: [{ clear: [
				"left",
				"right",
				"both",
				"none",
				"start",
				"end"
			] }],
			isolation: ["isolate", "isolation-auto"],
			"object-fit": [{ object: [
				"contain",
				"cover",
				"fill",
				"none",
				"scale-down"
			] }],
			"object-position": [{ object: x() }],
			overflow: [{ overflow: S() }],
			"overflow-x": [{ "overflow-x": S() }],
			"overflow-y": [{ "overflow-y": S() }],
			overscroll: [{ overscroll: C() }],
			"overscroll-x": [{ "overscroll-x": C() }],
			"overscroll-y": [{ "overscroll-y": C() }],
			position: [
				"static",
				"fixed",
				"absolute",
				"relative",
				"sticky"
			],
			inset: [{ inset: T() }],
			"inset-x": [{ "inset-x": T() }],
			"inset-y": [{ "inset-y": T() }],
			start: [{
				"inset-s": T(),
				start: T()
			}],
			end: [{
				"inset-e": T(),
				end: T()
			}],
			"inset-bs": [{ "inset-bs": T() }],
			"inset-be": [{ "inset-be": T() }],
			top: [{ top: T() }],
			right: [{ right: T() }],
			bottom: [{ bottom: T() }],
			left: [{ left: T() }],
			visibility: [
				"visible",
				"invisible",
				"collapse"
			],
			z: [{ z: [
				vJ,
				"auto",
				$,
				Q
			] }],
			basis: [{ basis: [
				gJ,
				"full",
				"auto",
				s,
				...w()
			] }],
			"flex-direction": [{ flex: [
				"row",
				"row-reverse",
				"col",
				"col-reverse"
			] }],
			"flex-wrap": [{ flex: [
				"nowrap",
				"wrap",
				"wrap-reverse"
			] }],
			flex: [{ flex: [
				_J,
				gJ,
				"auto",
				"initial",
				"none",
				Q
			] }],
			grow: [{ grow: [
				"",
				_J,
				$,
				Q
			] }],
			shrink: [{ shrink: [
				"",
				_J,
				$,
				Q
			] }],
			order: [{ order: [
				vJ,
				"first",
				"last",
				"none",
				$,
				Q
			] }],
			"grid-cols": [{ "grid-cols": E() }],
			"col-start-end": [{ col: D() }],
			"col-start": [{ "col-start": O() }],
			"col-end": [{ "col-end": O() }],
			"grid-rows": [{ "grid-rows": E() }],
			"row-start-end": [{ row: D() }],
			"row-start": [{ "row-start": O() }],
			"row-end": [{ "row-end": O() }],
			"grid-flow": [{ "grid-flow": [
				"row",
				"col",
				"dense",
				"row-dense",
				"col-dense"
			] }],
			"auto-cols": [{ "auto-cols": k() }],
			"auto-rows": [{ "auto-rows": k() }],
			gap: [{ gap: w() }],
			"gap-x": [{ "gap-x": w() }],
			"gap-y": [{ "gap-y": w() }],
			"justify-content": [{ justify: [...ee(), "normal"] }],
			"justify-items": [{ "justify-items": [...A(), "normal"] }],
			"justify-self": [{ "justify-self": ["auto", ...A()] }],
			"align-content": [{ content: ["normal", ...ee()] }],
			"align-items": [{ items: [...A(), { baseline: ["", "last"] }] }],
			"align-self": [{ self: [
				"auto",
				...A(),
				{ baseline: ["", "last"] }
			] }],
			"place-content": [{ "place-content": ee() }],
			"place-items": [{ "place-items": [...A(), "baseline"] }],
			"place-self": [{ "place-self": ["auto", ...A()] }],
			p: [{ p: w() }],
			px: [{ px: w() }],
			py: [{ py: w() }],
			ps: [{ ps: w() }],
			pe: [{ pe: w() }],
			pbs: [{ pbs: w() }],
			pbe: [{ pbe: w() }],
			pt: [{ pt: w() }],
			pr: [{ pr: w() }],
			pb: [{ pb: w() }],
			pl: [{ pl: w() }],
			m: [{ m: j() }],
			mx: [{ mx: j() }],
			my: [{ my: j() }],
			ms: [{ ms: j() }],
			me: [{ me: j() }],
			mbs: [{ mbs: j() }],
			mbe: [{ mbe: j() }],
			mt: [{ mt: j() }],
			mr: [{ mr: j() }],
			mb: [{ mb: j() }],
			ml: [{ ml: j() }],
			"space-x": [{ "space-x": w() }],
			"space-x-reverse": ["space-x-reverse"],
			"space-y": [{ "space-y": w() }],
			"space-y-reverse": ["space-y-reverse"],
			size: [{ size: M() }],
			"inline-size": [{ inline: ["auto", ...te()] }],
			"min-inline-size": [{ "min-inline": ["auto", ...te()] }],
			"max-inline-size": [{ "max-inline": ["none", ...te()] }],
			"block-size": [{ block: ["auto", ...N()] }],
			"min-block-size": [{ "min-block": ["auto", ...N()] }],
			"max-block-size": [{ "max-block": ["none", ...N()] }],
			w: [{ w: [
				s,
				"screen",
				...M()
			] }],
			"min-w": [{ "min-w": [
				s,
				"screen",
				"none",
				...M()
			] }],
			"max-w": [{ "max-w": [
				s,
				"screen",
				"none",
				"prose",
				{ screen: [o] },
				...M()
			] }],
			h: [{ h: [
				"screen",
				"lh",
				...M()
			] }],
			"min-h": [{ "min-h": [
				"screen",
				"lh",
				"none",
				...M()
			] }],
			"max-h": [{ "max-h": [
				"screen",
				"lh",
				...M()
			] }],
			"font-size": [{ text: [
				"base",
				n,
				IJ,
				kJ
			] }],
			"font-smoothing": ["antialiased", "subpixel-antialiased"],
			"font-style": ["italic", "not-italic"],
			"font-weight": [{ font: [
				r,
				HJ,
				jJ
			] }],
			"font-stretch": [{ "font-stretch": [
				"ultra-condensed",
				"extra-condensed",
				"condensed",
				"semi-condensed",
				"normal",
				"semi-expanded",
				"expanded",
				"extra-expanded",
				"ultra-expanded",
				yJ,
				Q
			] }],
			"font-family": [{ font: [
				LJ,
				MJ,
				t
			] }],
			"font-features": [{ "font-features": [Q] }],
			"fvn-normal": ["normal-nums"],
			"fvn-ordinal": ["ordinal"],
			"fvn-slashed-zero": ["slashed-zero"],
			"fvn-figure": ["lining-nums", "oldstyle-nums"],
			"fvn-spacing": ["proportional-nums", "tabular-nums"],
			"fvn-fraction": ["diagonal-fractions", "stacked-fractions"],
			tracking: [{ tracking: [
				i,
				$,
				Q
			] }],
			"line-clamp": [{ "line-clamp": [
				_J,
				"none",
				$,
				AJ
			] }],
			leading: [{ leading: [a, ...w()] }],
			"list-image": [{ "list-image": [
				"none",
				$,
				Q
			] }],
			"list-style-position": [{ list: ["inside", "outside"] }],
			"list-style-type": [{ list: [
				"disc",
				"decimal",
				"none",
				$,
				Q
			] }],
			"text-alignment": [{ text: [
				"left",
				"center",
				"right",
				"justify",
				"start",
				"end"
			] }],
			"placeholder-color": [{ placeholder: P() }],
			"text-color": [{ text: P() }],
			"text-decoration": [
				"underline",
				"overline",
				"line-through",
				"no-underline"
			],
			"text-decoration-style": [{ decoration: [...se(), "wavy"] }],
			"text-decoration-thickness": [{ decoration: [
				_J,
				"from-font",
				"auto",
				$,
				kJ
			] }],
			"text-decoration-color": [{ decoration: P() }],
			"underline-offset": [{ "underline-offset": [
				_J,
				"auto",
				$,
				Q
			] }],
			"text-transform": [
				"uppercase",
				"lowercase",
				"capitalize",
				"normal-case"
			],
			"text-overflow": [
				"truncate",
				"text-ellipsis",
				"text-clip"
			],
			"text-wrap": [{ text: [
				"wrap",
				"nowrap",
				"balance",
				"pretty"
			] }],
			indent: [{ indent: w() }],
			"tab-size": [{ tab: [
				vJ,
				$,
				Q
			] }],
			"vertical-align": [{ align: [
				"baseline",
				"top",
				"middle",
				"bottom",
				"text-top",
				"text-bottom",
				"sub",
				"super",
				$,
				Q
			] }],
			whitespace: [{ whitespace: [
				"normal",
				"nowrap",
				"pre",
				"pre-line",
				"pre-wrap",
				"break-spaces"
			] }],
			break: [{ break: [
				"normal",
				"words",
				"all",
				"keep"
			] }],
			wrap: [{ wrap: [
				"break-word",
				"anywhere",
				"normal"
			] }],
			hyphens: [{ hyphens: [
				"none",
				"manual",
				"auto"
			] }],
			content: [{ content: [
				"none",
				$,
				Q
			] }],
			"bg-attachment": [{ bg: [
				"fixed",
				"local",
				"scroll"
			] }],
			"bg-clip": [{ "bg-clip": [
				"border",
				"padding",
				"content",
				"text"
			] }],
			"bg-origin": [{ "bg-origin": [
				"border",
				"padding",
				"content"
			] }],
			"bg-position": [{ bg: ne() }],
			"bg-repeat": [{ bg: re() }],
			"bg-size": [{ bg: ie() }],
			"bg-image": [{ bg: [
				"none",
				{
					linear: [
						{ to: [
							"t",
							"tr",
							"r",
							"br",
							"b",
							"bl",
							"l",
							"tl"
						] },
						vJ,
						$,
						Q
					],
					radial: [
						"",
						$,
						Q
					],
					conic: [
						vJ,
						$,
						Q
					]
				},
				BJ,
				PJ
			] }],
			"bg-color": [{ bg: P() }],
			"gradient-from-pos": [{ from: ae() }],
			"gradient-via-pos": [{ via: ae() }],
			"gradient-to-pos": [{ to: ae() }],
			"gradient-from": [{ from: P() }],
			"gradient-via": [{ via: P() }],
			"gradient-to": [{ to: P() }],
			rounded: [{ rounded: oe() }],
			"rounded-s": [{ "rounded-s": oe() }],
			"rounded-e": [{ "rounded-e": oe() }],
			"rounded-t": [{ "rounded-t": oe() }],
			"rounded-r": [{ "rounded-r": oe() }],
			"rounded-b": [{ "rounded-b": oe() }],
			"rounded-l": [{ "rounded-l": oe() }],
			"rounded-ss": [{ "rounded-ss": oe() }],
			"rounded-se": [{ "rounded-se": oe() }],
			"rounded-ee": [{ "rounded-ee": oe() }],
			"rounded-es": [{ "rounded-es": oe() }],
			"rounded-tl": [{ "rounded-tl": oe() }],
			"rounded-tr": [{ "rounded-tr": oe() }],
			"rounded-br": [{ "rounded-br": oe() }],
			"rounded-bl": [{ "rounded-bl": oe() }],
			"border-w": [{ border: F() }],
			"border-w-x": [{ "border-x": F() }],
			"border-w-y": [{ "border-y": F() }],
			"border-w-s": [{ "border-s": F() }],
			"border-w-e": [{ "border-e": F() }],
			"border-w-bs": [{ "border-bs": F() }],
			"border-w-be": [{ "border-be": F() }],
			"border-w-t": [{ "border-t": F() }],
			"border-w-r": [{ "border-r": F() }],
			"border-w-b": [{ "border-b": F() }],
			"border-w-l": [{ "border-l": F() }],
			"divide-x": [{ "divide-x": F() }],
			"divide-x-reverse": ["divide-x-reverse"],
			"divide-y": [{ "divide-y": F() }],
			"divide-y-reverse": ["divide-y-reverse"],
			"border-style": [{ border: [
				...se(),
				"hidden",
				"none"
			] }],
			"divide-style": [{ divide: [
				...se(),
				"hidden",
				"none"
			] }],
			"border-color": [{ border: P() }],
			"border-color-x": [{ "border-x": P() }],
			"border-color-y": [{ "border-y": P() }],
			"border-color-s": [{ "border-s": P() }],
			"border-color-e": [{ "border-e": P() }],
			"border-color-bs": [{ "border-bs": P() }],
			"border-color-be": [{ "border-be": P() }],
			"border-color-t": [{ "border-t": P() }],
			"border-color-r": [{ "border-r": P() }],
			"border-color-b": [{ "border-b": P() }],
			"border-color-l": [{ "border-l": P() }],
			"divide-color": [{ divide: P() }],
			"outline-style": [{ outline: [
				...se(),
				"none",
				"hidden"
			] }],
			"outline-offset": [{ "outline-offset": [
				_J,
				$,
				Q
			] }],
			"outline-w": [{ outline: [
				"",
				_J,
				IJ,
				kJ
			] }],
			"outline-color": [{ outline: P() }],
			shadow: [{ shadow: [
				"",
				"none",
				u,
				VJ,
				FJ
			] }],
			"shadow-color": [{ shadow: P() }],
			"inset-shadow": [{ "inset-shadow": [
				"none",
				d,
				VJ,
				FJ
			] }],
			"inset-shadow-color": [{ "inset-shadow": P() }],
			"ring-w": [{ ring: F() }],
			"ring-w-inset": ["ring-inset"],
			"ring-color": [{ ring: P() }],
			"ring-offset-w": [{ "ring-offset": [_J, kJ] }],
			"ring-offset-color": [{ "ring-offset": P() }],
			"inset-ring-w": [{ "inset-ring": F() }],
			"inset-ring-color": [{ "inset-ring": P() }],
			"text-shadow": [{ "text-shadow": [
				"none",
				f,
				VJ,
				FJ
			] }],
			"text-shadow-color": [{ "text-shadow": P() }],
			opacity: [{ opacity: [
				_J,
				$,
				Q
			] }],
			"mix-blend": [{ "mix-blend": [
				...ce(),
				"plus-darker",
				"plus-lighter"
			] }],
			"bg-blend": [{ "bg-blend": ce() }],
			"mask-clip": [{ "mask-clip": [
				"border",
				"padding",
				"content",
				"fill",
				"stroke",
				"view"
			] }, "mask-no-clip"],
			"mask-composite": [{ mask: [
				"add",
				"subtract",
				"intersect",
				"exclude"
			] }],
			"mask-image-linear-pos": [{ "mask-linear": [_J] }],
			"mask-image-linear-from-pos": [{ "mask-linear-from": le() }],
			"mask-image-linear-to-pos": [{ "mask-linear-to": le() }],
			"mask-image-linear-from-color": [{ "mask-linear-from": P() }],
			"mask-image-linear-to-color": [{ "mask-linear-to": P() }],
			"mask-image-t-from-pos": [{ "mask-t-from": le() }],
			"mask-image-t-to-pos": [{ "mask-t-to": le() }],
			"mask-image-t-from-color": [{ "mask-t-from": P() }],
			"mask-image-t-to-color": [{ "mask-t-to": P() }],
			"mask-image-r-from-pos": [{ "mask-r-from": le() }],
			"mask-image-r-to-pos": [{ "mask-r-to": le() }],
			"mask-image-r-from-color": [{ "mask-r-from": P() }],
			"mask-image-r-to-color": [{ "mask-r-to": P() }],
			"mask-image-b-from-pos": [{ "mask-b-from": le() }],
			"mask-image-b-to-pos": [{ "mask-b-to": le() }],
			"mask-image-b-from-color": [{ "mask-b-from": P() }],
			"mask-image-b-to-color": [{ "mask-b-to": P() }],
			"mask-image-l-from-pos": [{ "mask-l-from": le() }],
			"mask-image-l-to-pos": [{ "mask-l-to": le() }],
			"mask-image-l-from-color": [{ "mask-l-from": P() }],
			"mask-image-l-to-color": [{ "mask-l-to": P() }],
			"mask-image-x-from-pos": [{ "mask-x-from": le() }],
			"mask-image-x-to-pos": [{ "mask-x-to": le() }],
			"mask-image-x-from-color": [{ "mask-x-from": P() }],
			"mask-image-x-to-color": [{ "mask-x-to": P() }],
			"mask-image-y-from-pos": [{ "mask-y-from": le() }],
			"mask-image-y-to-pos": [{ "mask-y-to": le() }],
			"mask-image-y-from-color": [{ "mask-y-from": P() }],
			"mask-image-y-to-color": [{ "mask-y-to": P() }],
			"mask-image-radial": [{ "mask-radial": [$, Q] }],
			"mask-image-radial-from-pos": [{ "mask-radial-from": le() }],
			"mask-image-radial-to-pos": [{ "mask-radial-to": le() }],
			"mask-image-radial-from-color": [{ "mask-radial-from": P() }],
			"mask-image-radial-to-color": [{ "mask-radial-to": P() }],
			"mask-image-radial-shape": [{ "mask-radial": ["circle", "ellipse"] }],
			"mask-image-radial-size": [{ "mask-radial": [{
				closest: ["side", "corner"],
				farthest: ["side", "corner"]
			}] }],
			"mask-image-radial-pos": [{ "mask-radial-at": b() }],
			"mask-image-conic-pos": [{ "mask-conic": [_J] }],
			"mask-image-conic-from-pos": [{ "mask-conic-from": le() }],
			"mask-image-conic-to-pos": [{ "mask-conic-to": le() }],
			"mask-image-conic-from-color": [{ "mask-conic-from": P() }],
			"mask-image-conic-to-color": [{ "mask-conic-to": P() }],
			"mask-mode": [{ mask: [
				"alpha",
				"luminance",
				"match"
			] }],
			"mask-origin": [{ "mask-origin": [
				"border",
				"padding",
				"content",
				"fill",
				"stroke",
				"view"
			] }],
			"mask-position": [{ mask: ne() }],
			"mask-repeat": [{ mask: re() }],
			"mask-size": [{ mask: ie() }],
			"mask-type": [{ "mask-type": ["alpha", "luminance"] }],
			"mask-image": [{ mask: [
				"none",
				$,
				Q
			] }],
			filter: [{ filter: [
				"",
				"none",
				$,
				Q
			] }],
			blur: [{ blur: ue() }],
			brightness: [{ brightness: [
				_J,
				$,
				Q
			] }],
			contrast: [{ contrast: [
				_J,
				$,
				Q
			] }],
			"drop-shadow": [{ "drop-shadow": [
				"",
				"none",
				p,
				VJ,
				FJ
			] }],
			"drop-shadow-color": [{ "drop-shadow": P() }],
			grayscale: [{ grayscale: [
				"",
				_J,
				$,
				Q
			] }],
			"hue-rotate": [{ "hue-rotate": [
				_J,
				$,
				Q
			] }],
			invert: [{ invert: [
				"",
				_J,
				$,
				Q
			] }],
			saturate: [{ saturate: [
				_J,
				$,
				Q
			] }],
			sepia: [{ sepia: [
				"",
				_J,
				$,
				Q
			] }],
			"backdrop-filter": [{ "backdrop-filter": [
				"",
				"none",
				$,
				Q
			] }],
			"backdrop-blur": [{ "backdrop-blur": ue() }],
			"backdrop-brightness": [{ "backdrop-brightness": [
				_J,
				$,
				Q
			] }],
			"backdrop-contrast": [{ "backdrop-contrast": [
				_J,
				$,
				Q
			] }],
			"backdrop-grayscale": [{ "backdrop-grayscale": [
				"",
				_J,
				$,
				Q
			] }],
			"backdrop-hue-rotate": [{ "backdrop-hue-rotate": [
				_J,
				$,
				Q
			] }],
			"backdrop-invert": [{ "backdrop-invert": [
				"",
				_J,
				$,
				Q
			] }],
			"backdrop-opacity": [{ "backdrop-opacity": [
				_J,
				$,
				Q
			] }],
			"backdrop-saturate": [{ "backdrop-saturate": [
				_J,
				$,
				Q
			] }],
			"backdrop-sepia": [{ "backdrop-sepia": [
				"",
				_J,
				$,
				Q
			] }],
			"border-collapse": [{ border: ["collapse", "separate"] }],
			"border-spacing": [{ "border-spacing": w() }],
			"border-spacing-x": [{ "border-spacing-x": w() }],
			"border-spacing-y": [{ "border-spacing-y": w() }],
			"table-layout": [{ table: ["auto", "fixed"] }],
			caption: [{ caption: ["top", "bottom"] }],
			transition: [{ transition: [
				"",
				"all",
				"colors",
				"opacity",
				"shadow",
				"transform",
				"none",
				$,
				Q
			] }],
			"transition-behavior": [{ transition: ["normal", "discrete"] }],
			duration: [{ duration: [
				_J,
				"initial",
				$,
				Q
			] }],
			ease: [{ ease: [
				"linear",
				"initial",
				_,
				$,
				Q
			] }],
			delay: [{ delay: [
				_J,
				$,
				Q
			] }],
			animate: [{ animate: [
				"none",
				v,
				$,
				Q
			] }],
			backface: [{ backface: ["hidden", "visible"] }],
			perspective: [{ perspective: [
				h,
				$,
				Q
			] }],
			"perspective-origin": [{ "perspective-origin": x() }],
			rotate: [{ rotate: de() }],
			"rotate-x": [{ "rotate-x": de() }],
			"rotate-y": [{ "rotate-y": de() }],
			"rotate-z": [{ "rotate-z": de() }],
			scale: [{ scale: fe() }],
			"scale-x": [{ "scale-x": fe() }],
			"scale-y": [{ "scale-y": fe() }],
			"scale-z": [{ "scale-z": fe() }],
			"scale-3d": ["scale-3d"],
			skew: [{ skew: pe() }],
			"skew-x": [{ "skew-x": pe() }],
			"skew-y": [{ "skew-y": pe() }],
			transform: [{ transform: [
				$,
				Q,
				"",
				"none",
				"gpu",
				"cpu"
			] }],
			"transform-origin": [{ origin: x() }],
			"transform-style": [{ transform: ["3d", "flat"] }],
			translate: [{ translate: me() }],
			"translate-x": [{ "translate-x": me() }],
			"translate-y": [{ "translate-y": me() }],
			"translate-z": [{ "translate-z": me() }],
			"translate-none": ["translate-none"],
			zoom: [{ zoom: [
				vJ,
				$,
				Q
			] }],
			accent: [{ accent: P() }],
			appearance: [{ appearance: ["none", "auto"] }],
			"caret-color": [{ caret: P() }],
			"color-scheme": [{ scheme: [
				"normal",
				"dark",
				"light",
				"light-dark",
				"only-dark",
				"only-light"
			] }],
			cursor: [{ cursor: [
				"auto",
				"default",
				"pointer",
				"wait",
				"text",
				"move",
				"help",
				"not-allowed",
				"none",
				"context-menu",
				"progress",
				"cell",
				"crosshair",
				"vertical-text",
				"alias",
				"copy",
				"no-drop",
				"grab",
				"grabbing",
				"all-scroll",
				"col-resize",
				"row-resize",
				"n-resize",
				"e-resize",
				"s-resize",
				"w-resize",
				"ne-resize",
				"nw-resize",
				"se-resize",
				"sw-resize",
				"ew-resize",
				"ns-resize",
				"nesw-resize",
				"nwse-resize",
				"zoom-in",
				"zoom-out",
				$,
				Q
			] }],
			"field-sizing": [{ "field-sizing": ["fixed", "content"] }],
			"pointer-events": [{ "pointer-events": ["auto", "none"] }],
			resize: [{ resize: [
				"none",
				"",
				"y",
				"x"
			] }],
			"scroll-behavior": [{ scroll: ["auto", "smooth"] }],
			"scrollbar-thumb-color": [{ "scrollbar-thumb": P() }],
			"scrollbar-track-color": [{ "scrollbar-track": P() }],
			"scrollbar-gutter": [{ "scrollbar-gutter": [
				"auto",
				"stable",
				"both"
			] }],
			"scrollbar-w": [{ scrollbar: [
				"auto",
				"thin",
				"none"
			] }],
			"scroll-m": [{ "scroll-m": w() }],
			"scroll-mx": [{ "scroll-mx": w() }],
			"scroll-my": [{ "scroll-my": w() }],
			"scroll-ms": [{ "scroll-ms": w() }],
			"scroll-me": [{ "scroll-me": w() }],
			"scroll-mbs": [{ "scroll-mbs": w() }],
			"scroll-mbe": [{ "scroll-mbe": w() }],
			"scroll-mt": [{ "scroll-mt": w() }],
			"scroll-mr": [{ "scroll-mr": w() }],
			"scroll-mb": [{ "scroll-mb": w() }],
			"scroll-ml": [{ "scroll-ml": w() }],
			"scroll-p": [{ "scroll-p": w() }],
			"scroll-px": [{ "scroll-px": w() }],
			"scroll-py": [{ "scroll-py": w() }],
			"scroll-ps": [{ "scroll-ps": w() }],
			"scroll-pe": [{ "scroll-pe": w() }],
			"scroll-pbs": [{ "scroll-pbs": w() }],
			"scroll-pbe": [{ "scroll-pbe": w() }],
			"scroll-pt": [{ "scroll-pt": w() }],
			"scroll-pr": [{ "scroll-pr": w() }],
			"scroll-pb": [{ "scroll-pb": w() }],
			"scroll-pl": [{ "scroll-pl": w() }],
			"snap-align": [{ snap: [
				"start",
				"end",
				"center",
				"align-none"
			] }],
			"snap-stop": [{ snap: ["normal", "always"] }],
			"snap-type": [{ snap: [
				"none",
				"x",
				"y",
				"both"
			] }],
			"snap-strictness": [{ snap: ["mandatory", "proximity"] }],
			touch: [{ touch: [
				"auto",
				"none",
				"manipulation"
			] }],
			"touch-x": [{ "touch-pan": [
				"x",
				"left",
				"right"
			] }],
			"touch-y": [{ "touch-pan": [
				"y",
				"up",
				"down"
			] }],
			"touch-pz": ["touch-pinch-zoom"],
			select: [{ select: [
				"none",
				"text",
				"all",
				"auto"
			] }],
			"will-change": [{ "will-change": [
				"auto",
				"scroll",
				"contents",
				"transform",
				$,
				Q
			] }],
			fill: [{ fill: ["none", ...P()] }],
			"stroke-w": [{ stroke: [
				_J,
				IJ,
				kJ,
				AJ
			] }],
			stroke: [{ stroke: ["none", ...P()] }],
			"forced-color-adjust": [{ "forced-color-adjust": ["auto", "none"] }]
		},
		conflictingClassGroups: {
			"container-named": ["container-type"],
			overflow: ["overflow-x", "overflow-y"],
			overscroll: ["overscroll-x", "overscroll-y"],
			inset: [
				"inset-x",
				"inset-y",
				"inset-bs",
				"inset-be",
				"start",
				"end",
				"top",
				"right",
				"bottom",
				"left"
			],
			"inset-x": ["right", "left"],
			"inset-y": ["top", "bottom"],
			flex: [
				"basis",
				"grow",
				"shrink"
			],
			gap: ["gap-x", "gap-y"],
			p: [
				"px",
				"py",
				"ps",
				"pe",
				"pbs",
				"pbe",
				"pt",
				"pr",
				"pb",
				"pl"
			],
			px: ["pr", "pl"],
			py: ["pt", "pb"],
			m: [
				"mx",
				"my",
				"ms",
				"me",
				"mbs",
				"mbe",
				"mt",
				"mr",
				"mb",
				"ml"
			],
			mx: ["mr", "ml"],
			my: ["mt", "mb"],
			size: ["w", "h"],
			"font-size": ["leading"],
			"fvn-normal": [
				"fvn-ordinal",
				"fvn-slashed-zero",
				"fvn-figure",
				"fvn-spacing",
				"fvn-fraction"
			],
			"fvn-ordinal": ["fvn-normal"],
			"fvn-slashed-zero": ["fvn-normal"],
			"fvn-figure": ["fvn-normal"],
			"fvn-spacing": ["fvn-normal"],
			"fvn-fraction": ["fvn-normal"],
			"line-clamp": ["display", "overflow"],
			rounded: [
				"rounded-s",
				"rounded-e",
				"rounded-t",
				"rounded-r",
				"rounded-b",
				"rounded-l",
				"rounded-ss",
				"rounded-se",
				"rounded-ee",
				"rounded-es",
				"rounded-tl",
				"rounded-tr",
				"rounded-br",
				"rounded-bl"
			],
			"rounded-s": ["rounded-ss", "rounded-es"],
			"rounded-e": ["rounded-se", "rounded-ee"],
			"rounded-t": ["rounded-tl", "rounded-tr"],
			"rounded-r": ["rounded-tr", "rounded-br"],
			"rounded-b": ["rounded-br", "rounded-bl"],
			"rounded-l": ["rounded-tl", "rounded-bl"],
			"border-spacing": ["border-spacing-x", "border-spacing-y"],
			"border-w": [
				"border-w-x",
				"border-w-y",
				"border-w-s",
				"border-w-e",
				"border-w-bs",
				"border-w-be",
				"border-w-t",
				"border-w-r",
				"border-w-b",
				"border-w-l"
			],
			"border-w-x": ["border-w-r", "border-w-l"],
			"border-w-y": ["border-w-t", "border-w-b"],
			"border-color": [
				"border-color-x",
				"border-color-y",
				"border-color-s",
				"border-color-e",
				"border-color-bs",
				"border-color-be",
				"border-color-t",
				"border-color-r",
				"border-color-b",
				"border-color-l"
			],
			"border-color-x": ["border-color-r", "border-color-l"],
			"border-color-y": ["border-color-t", "border-color-b"],
			translate: [
				"translate-x",
				"translate-y",
				"translate-none"
			],
			"translate-none": [
				"translate",
				"translate-x",
				"translate-y",
				"translate-z"
			],
			"scroll-m": [
				"scroll-mx",
				"scroll-my",
				"scroll-ms",
				"scroll-me",
				"scroll-mbs",
				"scroll-mbe",
				"scroll-mt",
				"scroll-mr",
				"scroll-mb",
				"scroll-ml"
			],
			"scroll-mx": ["scroll-mr", "scroll-ml"],
			"scroll-my": ["scroll-mt", "scroll-mb"],
			"scroll-p": [
				"scroll-px",
				"scroll-py",
				"scroll-ps",
				"scroll-pe",
				"scroll-pbs",
				"scroll-pbe",
				"scroll-pt",
				"scroll-pr",
				"scroll-pb",
				"scroll-pl"
			],
			"scroll-px": ["scroll-pr", "scroll-pl"],
			"scroll-py": ["scroll-pt", "scroll-pb"],
			touch: [
				"touch-x",
				"touch-y",
				"touch-pz"
			],
			"touch-x": ["touch"],
			"touch-y": ["touch"],
			"touch-pz": ["touch"]
		},
		conflictingClassGroupModifiers: { "font-size": ["leading"] },
		postfixLookupClassGroups: ["container-type"],
		orderSensitiveModifiers: [
			"*",
			"**",
			"after",
			"backdrop",
			"before",
			"details-content",
			"file",
			"first-letter",
			"first-line",
			"marker",
			"placeholder",
			"selection"
		]
	};
}, eY = (e, { cacheSize: t, prefix: n, experimentalParseClassName: r, extend: i = {}, override: a = {} }) => (tY(e, "cacheSize", t), tY(e, "prefix", n), tY(e, "experimentalParseClassName", r), nY(e.theme, a.theme), nY(e.classGroups, a.classGroups), nY(e.conflictingClassGroups, a.conflictingClassGroups), nY(e.conflictingClassGroupModifiers, a.conflictingClassGroupModifiers), tY(e, "postfixLookupClassGroups", a.postfixLookupClassGroups), tY(e, "orderSensitiveModifiers", a.orderSensitiveModifiers), rY(e.theme, i.theme), rY(e.classGroups, i.classGroups), rY(e.conflictingClassGroups, i.conflictingClassGroups), rY(e.conflictingClassGroupModifiers, i.conflictingClassGroupModifiers), iY(e, i, "postfixLookupClassGroups"), iY(e, i, "orderSensitiveModifiers"), e), tY = (e, t, n) => {
	n !== void 0 && (e[t] = n);
}, nY = (e, t) => {
	if (t) for (let n in t) tY(e, n, t[n]);
}, rY = (e, t) => {
	if (t) for (let n in t) iY(e, t, n);
}, iY = (e, t, n) => {
	let r = t[n];
	r !== void 0 && (e[n] = e[n] ? e[n].concat(r) : r);
}, aY = (e, ...t) => typeof e == "function" ? aJ($J, e, ...t) : aJ(() => eY($J(), e), ...t), oY = "~effect/reactivity/AsyncResult", sY = (e) => R_(e, oY), cY = {
	[oY]: {
		E: a_,
		A: a_
	},
	pipe() {
		return n_(this, arguments);
	},
	[ov](e) {
		if (!sY(e) || this._tag !== e._tag || this.waiting !== e.waiting) return !1;
		switch (this._tag) {
			case "Initial": return !0;
			case "Success": return sv(this.value, e.value);
			case "Failure": return sv(this.cause, e.cause);
		}
	},
	[B_]() {
		let e = Y_(`${this._tag}:${this.waiting}`);
		return this._tag === "Initial" ? e : W_(e)(this._tag === "Success" ? V_(this.value) : V_(this.cause));
	}
}, lY = (e, t) => e._tag === "Success" ? hY(e.value) : vY(e.cause, { previous: t }), uY = (e) => e._tag === "None" ? pY(!0) : bY(e.value), dY = (e) => e._tag === "Initial", fY = (e) => e._tag !== "Initial", pY = (e = !1) => {
	let t = Object.create(cY);
	return t._tag = "Initial", t.waiting = e, t;
}, mY = (e) => e._tag === "Success", hY = (e, t) => {
	let n = Object.create(cY);
	return n._tag = "Success", n.value = e, n.waiting = t?.waiting ?? !1, n.timestamp = t?.timestamp ?? Date.now(), n;
}, gY = (e) => e._tag === "Failure", _Y = (e, t) => {
	let n = Object.create(cY);
	return n._tag = "Failure", n.cause = e, n.previousSuccess = t?.previousSuccess ?? Ob(), n.waiting = t?.waiting ?? !1, n;
}, vY = (e, t) => _Y(e, {
	previousSuccess: zb(t.previous, (e) => mY(e) ? kb(e) : gY(e) ? e.previousSuccess : Ob()),
	waiting: t.waiting
}), yY = (e, t) => vY(yD(e), t), bY = /*#__PURE__*/ R((e) => sY(e[0]), (e, t) => {
	if (e.waiting) return t?.touch ? xY(e) : e;
	let n = Object.assign(Object.create(cY), e);
	return n.waiting = !0, t?.touch && mY(n) && (n.timestamp = Date.now()), n;
}), xY = (e) => mY(e) ? hY(e.value, { waiting: e.waiting }) : e, SY = /*#__PURE__*/ R(2, (e, t) => e._tag === "Failure" ? vY(e.cause, {
	previous: t,
	waiting: e.waiting
}) : e), CY = (e) => e._tag === "Success" ? kb(e.value) : e._tag === "Failure" ? Rb(e.previousSuccess, (e) => e.value) : Ob(), wY = /*#__PURE__*/ R(2, (e, t) => Pb(CY(e), t)), TY = (e) => Lb(CY(e), () => new wD("AsyncResult.getOrThrow: no value found")), EY = (e) => {
	switch (e._tag) {
		case "Success": return jE(e.value);
		case "Failure": return ME(e.cause);
		default: return NE(new wD());
	}
}, DY = (e, t) => !sY(e) || !sY(t) ? !0 : dY(t) ? dY(e) : mY(e) && mY(t) ? t.timestamp >= e.timestamp : !0, OY = "~effect/reactivity/AtomRegistry", kY = (e) => new LY(e?.initialValues, e?.scheduleTask, e?.timeoutResolution, e?.defaultIdleTTL), AY = /*#__PURE__*/ Ub(OY), jY = { immediate: !0 }, MY = (e) => {
	e();
}, NY = {};
function PY(e, t) {
	let n = NY;
	for (let r of e) try {
		t(r);
	} catch (e) {
		n === NY && (n = e);
	}
	if (n !== NY) throw n;
}
var FY = "~effect-atom/atom/Atom/Serializable", IY = (e) => FY in e ? e[FY].key : e, LY = class {
	[OY];
	timeoutResolution;
	defaultIdleTTL;
	scheduler;
	schedulerAsync;
	dispatcher;
	onNodeAdded;
	onNodeRemoved;
	constructor(e, t, n, r) {
		if (this[OY] = OY, this.scheduler = new AS("sync", t), this.schedulerAsync = new AS("async", t), this.dispatcher = this.schedulerAsync.makeDispatcher(), this.defaultIdleTTL = r, this.timeoutResolution = n === void 0 && r !== void 0 ? Math.round(r / 2) : n ?? 1e3, e !== void 0) for (let [t, n, r] of e) {
			let e = t;
			for (; e.initialValueTarget;) e = e.initialValueTarget;
			this.ensureNode(e).setInitialValue(n, r?.skipInitialRun);
		}
	}
	nodes = /*#__PURE__*/ new Map();
	preloadedSerializable = /*#__PURE__*/ new Map();
	timeoutBuckets = /*#__PURE__*/ new Map();
	nodeTimeoutBucket = /*#__PURE__*/ new Map();
	disposed = !1;
	getNodes() {
		return this.nodes;
	}
	get(e) {
		return this.ensureNode(e).value();
	}
	set(e, t) {
		e.write(this.ensureNode(e).writeContext, t);
	}
	setSerializable(e, t) {
		this.preloadedSerializable.set(e, t);
	}
	modify(e, t) {
		let n = this.ensureNode(e), r = t(n.value());
		return e.write(n.writeContext, r[1]), r[0];
	}
	update(e, t) {
		let n = this.ensureNode(e);
		e.write(n.writeContext, t(n.value()));
	}
	refresh = (e) => {
		FY in e && (e = this.ensureNode(e).atom), e.refresh === void 0 ? this.invalidateAtom(e) : e.refresh(this.refresh);
	};
	subscribe(e, t, n) {
		let r = this.ensureNode(e);
		if (n?.immediate) t(r.value());
		else try {
			r.value();
		} catch (e) {
			if ((r.state & RY.waitingForValue) === 0) throw e;
		}
		let i = r.subscribe(function() {
			t(r._value);
		});
		return () => {
			i(), r.canBeRemoved && this.scheduleNodeRemoval(r);
		};
	}
	mount(e) {
		return this.subscribe(e, u_, jY);
	}
	atomHasTtl(e) {
		return !e.keepAlive && e.idleTTL !== 0 && (e.idleTTL !== void 0 || this.defaultIdleTTL !== void 0);
	}
	ensureNode(e) {
		let t = IY(e), n = this.nodes.get(t);
		if (n === void 0 ? (n = this.createNode(e), this.nodes.set(t, n), this.onNodeAdded?.(n)) : this.atomHasTtl(e) && this.removeNodeTimeout(n), typeof t == "string" && this.preloadedSerializable.has(t)) {
			let r = this.preloadedSerializable.get(t);
			this.preloadedSerializable.delete(t);
			let i = e[FY], a;
			try {
				a = i.decode(r);
			} catch (e) {
				if (XP(e)) return n;
				throw e;
			}
			let o = e;
			for (; o.initialValueTarget;) o = o.initialValueTarget;
			let s = o === e ? n : this.ensureNode(o);
			DY(s._value, a) && s.setInitialValue(a, i.skipInitialRun);
		}
		return n;
	}
	createNode(e) {
		if (this.disposed) throw Error(`Cannot access Atom ${e}: registry is disposed`);
		return e.keepAlive || this.scheduleAtomRemoval(e), new BY(this, e);
	}
	invalidateAtom = (e) => {
		let t = this.ensureNode(e);
		t.skipInitialRun && (t.preserveInitialValueOnBuild = !1), t.skipInitialRun = !1, t.invalidate();
	};
	scheduleAtomRemoval(e) {
		this.dispatcher.scheduleTask(() => {
			let t = this.nodes.get(IY(e));
			t !== void 0 && t.canBeRemoved && this.removeNode(t);
		}, 0);
	}
	scheduleNodeRemoval(e) {
		this.dispatcher.scheduleTask(() => {
			e.canBeRemoved && this.removeNode(e);
		}, 0);
	}
	removeNode(e) {
		this.atomHasTtl(e.atom) ? this.setNodeTimeout(e) : (this.nodes.delete(IY(e.atom)), e.remove(), this.onNodeRemoved?.(e));
	}
	setNodeTimeout(e) {
		if (this.nodeTimeoutBucket.has(e)) return;
		let t = e.atom.idleTTL ?? this.defaultIdleTTL;
		if (this.#e !== null && (t -= this.#e, t <= 0)) {
			this.nodes.delete(IY(e.atom)), e.remove(), this.onNodeRemoved?.(e);
			return;
		}
		let n = Math.ceil(t / this.timeoutResolution) * this.timeoutResolution, r = Date.now() + n, i = r - r % this.timeoutResolution + this.timeoutResolution, a = this.timeoutBuckets.get(i);
		a === void 0 && (a = [/* @__PURE__ */ new Set(), setTimeout(() => this.sweepBucket(i), i - Date.now())], this.timeoutBuckets.set(i, a)), a[0].add(e), this.nodeTimeoutBucket.set(e, i);
	}
	removeNodeTimeout(e) {
		let t = this.nodeTimeoutBucket.get(e);
		if (t === void 0) return;
		this.nodeTimeoutBucket.delete(e), this.scheduleNodeRemoval(e);
		let [n, r] = this.timeoutBuckets.get(t);
		n.delete(e), n.size === 0 && (clearTimeout(r), this.timeoutBuckets.delete(t));
	}
	#e = null;
	sweepBucket(e) {
		let t = this.timeoutBuckets.get(e)[0];
		this.timeoutBuckets.delete(e), PY(t, this.removeIdleNode);
	}
	removeIdleNode = (e) => {
		if (this.nodeTimeoutBucket.delete(e), e.canBeRemoved) {
			this.nodes.delete(IY(e.atom)), this.onNodeRemoved?.(e), this.#e = e.atom.idleTTL ?? this.defaultIdleTTL;
			try {
				e.remove();
			} finally {
				this.#e = null;
			}
		}
	};
	reset() {
		this.timeoutBuckets.forEach(([, e]) => clearTimeout(e)), this.timeoutBuckets.clear(), this.nodeTimeoutBucket.clear();
		let e = Array.from(this.nodes.values());
		this.nodes.clear();
		for (let t of e) t.state = zY.removed;
		PY(e, this.destroyNode);
	}
	destroyNode = (e) => {
		e.remove(), this.onNodeRemoved?.(e);
	};
	dispose() {
		this.disposed = !0, this.reset();
	}
}, RY = {
	alive: 1,
	initialized: 2,
	waitingForValue: 4
}, zY = {
	uninitialized: RY.alive | RY.waitingForValue,
	stale: RY.alive | RY.initialized | RY.waitingForValue,
	valid: RY.alive | RY.initialized,
	removed: 0
}, BY = class {
	constructor(e, t) {
		this.registry = e, this.atom = t, this.writeContext = new WY(e, this);
	}
	registry;
	atom;
	state = zY.uninitialized;
	lifetime;
	writeContext;
	preserveInitialValueOnBuild = !1;
	skipInitialRun = !1;
	keptParents;
	invalidatedDuringBuild = !1;
	failed = !1;
	parents = /*#__PURE__*/ new Set();
	children = /*#__PURE__*/ new Set();
	listeners = /*#__PURE__*/ new Set();
	observedChildren = 0;
	currentState() {
		switch (this.state) {
			case zY.uninitialized: return "uninitialized";
			case zY.stale: return "stale";
			case zY.valid: return "valid";
			default: return "removed";
		}
	}
	get canBeRemoved() {
		return !this.atom.keepAlive && this.listeners.size === 0 && this.children.size === 0 && this.state !== 0;
	}
	get building() {
		return this.lifetime !== void 0 && this.lifetime.reads !== void 0;
	}
	get isObserved() {
		return !this.atom.lazy || this.listeners.size > 0 || this.observedChildren > 0;
	}
	childObserved(e) {
		let t = this.isObserved;
		this.observedChildren += e, t !== this.isObserved && this.observedChanged(e);
	}
	observedChanged(e) {
		for (let t of this.parents) t.childObserved(e);
	}
	_value = void 0;
	value() {
		for (; (this.state & RY.waitingForValue) !== 0;) this.build();
		return this._value;
	}
	build() {
		let e = UY(this);
		try {
			this.disposeLifetime();
		} catch (t) {
			e.failure = t;
		}
		this.invalidatedDuringBuild = !1, this.lifetime = e;
		let t, n = !1;
		try {
			t = this.atom.read(e), n = !0;
		} finally {
			let t = e.reads;
			e.reads = void 0, this.lifetime === e && (this.dropUnread(t), n || this.fail());
		}
		if (this.lifetime === e && (this.state & RY.waitingForValue) !== 0 && (this.skipInitialRun && sY(this._value) && this._value.waiting && sY(t) && gY(t) && (this.preserveInitialValueOnBuild = !1, this.skipInitialRun = !1), this.preserveInitialValueOnBuild ? (this.preserveInitialValueOnBuild = !1, this.skipInitialRun && (this.keptParents = Array.from(this.parents, (e) => [e, e.lifetime])), this.failed = !1, this.state = zY.valid) : this.setValue(t)), e.failure !== NY) throw e.failure;
	}
	fail() {
		this.failed = !0;
		try {
			this.invalidateChildren();
		} catch {}
	}
	readTracked(e, t) {
		let n = this.registry.ensureNode(e);
		this.parents.has(n) || (this.parents.add(n), n.children.add(this), this.isObserved && n.childObserved(1));
		try {
			return n.value();
		} catch (e) {
			if (t.reads === void 0 || n.state !== zY.valid) throw e;
			return t.failure === NY && (t.failure = e), n._value;
		} finally {
			t.reads !== void 0 && !t.disposed && t.reads.add(n);
		}
	}
	dropUnread(e) {
		if (e.size === this.parents.size) return;
		let t = this.isObserved;
		for (let n of this.parents) e.has(n) || (this.parents.delete(n), n.children.delete(this), t && n.childObserved(-1), n.canBeRemoved && this.registry.scheduleNodeRemoval(n));
	}
	valueOption() {
		return (this.state & RY.initialized) === 0 ? Ob() : kb(this._value);
	}
	setInitialValue(e, t = !1) {
		(this.state & RY.initialized) === 0 ? (this.preserveInitialValueOnBuild = !0, this.skipInitialRun = t, this.state = zY.stale, this._value = e, this.listeners.size > 0 && this.announce()) : this.setValue(e);
	}
	setValue(e) {
		let t = this.failed;
		this.failed = !1;
		let n = (this.state & RY.initialized) !== 0;
		if (this.state = zY.valid, n && this.atom.equals(this._value, e)) {
			t && this.invalidateChildren();
			return;
		}
		this._value = e;
		let r = NY;
		try {
			(n || t) && this.invalidateChildren();
		} catch (e) {
			r = e;
		}
		if (this.listeners.size > 0) try {
			this.announce();
		} catch (e) {
			r === NY && (r = e);
		}
		if (r !== NY) throw r;
	}
	announce() {
		KY.phase === GY.collect ? KY.notify.add(this) : this.notify();
	}
	invalidate() {
		if (this.state === zY.valid) {
			this.state = zY.stale;
			try {
				this.disposeLifetime();
			} finally {
				this.propagate();
			}
		} else this.building && KY.phase !== GY.collect ? this.build() : this.propagate();
	}
	propagate() {
		KY.phase === GY.collect ? (this.building && (this.invalidatedDuringBuild = !0), KY.stale.push(this)) : this.isObserved ? this.value() : this.invalidateChildren();
	}
	invalidateChildren() {
		if (this.children.size === 0) return;
		let e = NY;
		for (let t of Array.from(this.children)) if (t.affectedBy(this)) try {
			t.invalidate();
		} catch (t) {
			e === NY && (e = t);
		}
		if (e !== NY) throw e;
	}
	affectedBy(e) {
		if (this.state === zY.valid) return !0;
		let t = this.lifetime?.reads;
		return t === void 0 ? this.isObserved && e.state === zY.valid : t.has(e);
	}
	notify() {
		KY.phase === GY.commit && KY.notify.delete(this), PY(this.listeners, MY);
	}
	disposeLifetime() {
		let e = this.lifetime;
		e !== void 0 && (this.lifetime = void 0, e.dispose());
	}
	remove() {
		let e = this.isObserved;
		this.state = zY.removed, this.listeners.clear();
		try {
			this.disposeLifetime();
		} finally {
			let t = Array.from(this.parents);
			this.parents.clear(), PY(t, (t) => {
				t.children.delete(this), e && t.childObserved(-1), t.canBeRemoved && this.registry.removeNode(t);
			});
		}
	}
	subscribe(e) {
		let t = this.isObserved;
		return this.listeners.add(e), t || this.observedChanged(1), () => {
			this.listeners.delete(e) && !this.isObserved && this.observedChanged(-1);
		};
	}
}, VY = (e) => {
	let t = e, n = t.node;
	if (!n.skipInitialRun) return !1;
	let r = n.keptParents;
	return n.skipInitialRun = !1, n.keptParents = void 0, n._value.waiting ? (n.preserveInitialValueOnBuild = !1, !1) : !t.isFn && !dY(n._value) && (r === void 0 || r.every(([e, t]) => e.lifetime === t));
}, HY = {
	get registry() {
		return this.node.registry;
	},
	addFinalizer(e) {
		if (this.disposed) return e();
		this.finalizers ??= [], this.finalizers.push(e);
	},
	get(e) {
		return this.disposed ? this.node.registry.get(e) : this.node.readTracked(e, this);
	},
	result(e, t) {
		if (this.disposed || this.isFn) return this.resultOnce(e, t);
		let n = this.get(e);
		if (t?.suspendOnWaiting && n.waiting) return AO;
		switch (n._tag) {
			case "Initial": return AO;
			case "Failure": return ME(n.cause);
			case "Success": return z(n.value);
		}
	},
	resultOnce(e, t) {
		return kO((n) => {
			let r = this.once(e);
			if (r._tag !== "Initial" && !(t?.suspendOnWaiting && r.waiting)) return n(EY(r));
			let i = this.node.registry.subscribe(e, (e) => {
				e._tag === "Initial" || t?.suspendOnWaiting && e.waiting || (i(), n(EY(e)));
			}, { immediate: !1 });
			return DO(i);
		});
	},
	setResult(e, t) {
		return this.disposed ? AO : (this.node.registry.set(e, t), this.resultOnce(e, { suspendOnWaiting: !0 }));
	},
	some(e) {
		if (this.disposed || this.isFn) return this.someOnce(e);
		let t = this.get(e);
		return t._tag === "None" ? AO : z(t.value);
	},
	someOnce(e) {
		return kO((t) => {
			let n = this.once(e);
			if (Mb(n)) return t(z(n.value));
			let r = this.node.registry.subscribe(e, (e) => {
				jb(e) || (r(), t(z(e.value)));
			}, { immediate: !1 });
			return DO(r);
		});
	},
	once(e) {
		return this.node.registry.get(e);
	},
	self() {
		return this.disposed ? Ob() : this.node.valueOption();
	},
	refresh(e) {
		this.disposed || this.node.registry.refresh(e);
	},
	refreshSelf() {
		this.disposed || this.node.invalidate();
	},
	mount(e) {
		this.disposed || this.addFinalizer(this.node.registry.mount(e));
	},
	subscribe(e, t, n) {
		this.disposed || this.addFinalizer(this.node.registry.subscribe(e, t, n));
	},
	setSelf(e) {
		this.disposed || this.node.setValue(e);
	},
	set(e, t) {
		this.disposed || this.node.registry.set(e, t);
	},
	stream(e, t) {
		return this.disposed ? vB : _B((n) => DO(() => {
			this.subscribe(e, (e) => oz(n, e), { immediate: !t?.withoutInitialValue });
		}));
	},
	streamResult(e, t) {
		return this.stream(e, t).pipe(CB(fY), SB((e) => e._tag === "Success" ? z(e.value) : NO(e.cause)));
	},
	dispose() {
		if (this.disposed = !0, this.finalizers === void 0) return;
		let e = this.finalizers;
		this.finalizers = void 0, PY(e.reverse(), MY);
	}
}, UY = (e) => {
	function t(n) {
		return t.disposed || t.isFn ? e.registry.get(n) : e.readTracked(n, t);
	}
	return Object.setPrototypeOf(t, HY), t.isFn = !1, t.disposed = !1, t.finalizers = void 0, t.node = e, t.reads = /* @__PURE__ */ new Set(), t.failure = NY, t;
}, WY = class {
	constructor(e, t) {
		this.registry = e, this.node = t;
	}
	registry;
	node;
	get(e) {
		return this.registry.get(e);
	}
	set(e, t) {
		return this.registry.set(e, t);
	}
	setSelf(e) {
		return this.node.setValue(e);
	}
	refreshSelf() {
		return this.node.invalidate();
	}
}, GY = {
	disabled: 0,
	collect: 1,
	commit: 2
}, KY = {
	phase: GY.disabled,
	depth: 0,
	stale: [],
	notify: /*#__PURE__*/ new Set()
};
function qY(e) {
	let t = KY.phase;
	KY.phase = GY.collect, KY.depth++;
	let n = NY;
	try {
		e();
	} catch (e) {
		n = e;
	}
	if (KY.depth === 1) {
		let { notify: e, stale: t } = KY, r = 0;
		do {
			for (KY.phase = GY.collect; r < t.length; r++) try {
				JY(t[r]);
			} catch (e) {
				n === NY && (n = e);
			}
			KY.phase = GY.commit;
			for (let t of e) try {
				t.notify();
			} catch (e) {
				n === NY && (n = e);
			}
		} while (r < t.length);
		KY.stale = [], e.clear();
	}
	if (KY.depth--, KY.phase = t, n !== NY) throw n;
}
function JY(e) {
	if (e.state === zY.valid) {
		if (!e.invalidatedDuringBuild) return;
		e.invalidatedDuringBuild = !1, e.state = zY.stale, e.disposeLifetime();
	}
	e.value();
}
// ../../node_modules/.pnpm/effect@4.1.5_patch_hash=14a7acd734809d8dddbf2c19c4ec01fdd2ffae60a612de42b5ed29860216052a/node_modules/effect/dist/reactivity/Atom.js
var YY = "~effect/reactivity/Atom", XY = (e) => R_(e, YY), ZY = "~effect/reactivity/Atom/Writable", QY = /*#__PURE__*/ (/* @__PURE__ */ R(2, (e, t) => {
	let n = Bx(t), r = Xx(n);
	return Object.assign(Object.create(Object.getPrototypeOf(e)), {
		...e,
		keepAlive: !r,
		idleTTL: r ? iS(n) : void 0
	});
}))(0), $Y = {
	[YY]: YY,
	equals: Object.is,
	...ay,
	toJSON() {
		return {
			_id: "Atom",
			keepAlive: this.keepAlive,
			lazy: this.lazy,
			label: this.label && [this.label[0], this.label[1]]
		};
	}
}, eX = {
	...$Y,
	atom(e, t) {
		let n = cX(e, t);
		return iX((e) => {
			let t = e.self(), r = e(this);
			return r._tag === "Initial" && r.waiting ? uY(t) : r._tag === "Success" ? n(e, r.value) : SY(r, t);
		});
	},
	fn(e, t) {
		return arguments.length === 0 ? (e, t) => tX(this, e, t) : tX(this, e, t);
	},
	pull(e, t) {
		let n = QY(dX(0));
		return TX(n, iX((r) => {
			let i = r.self(), a = r(this);
			return a._tag === "Success" ? pX(r, wX(r, n, e, t), pY(!0), a.value) : SY(a, i);
		}));
	},
	subscriptionRef(e) {
		return bX(QY(iX((t) => {
			let n = t.self(), r = t(this);
			if (r._tag !== "Success") return SY(r, n);
			let i = typeof e == "function" ? e(t) : e;
			return PW(i) ? i : pX(t, i, pY(!0), r.value);
		})), (e, t) => yX(e, t, TY(e(this))));
	}
}, tX = (e, t, n) => {
	let [r, i, a] = CX(n?.reactivityKeys ? (e, r) => {
		let i = t(e, r);
		return bO(i) ? OW(i, n.reactivityKeys) : wB(i, kW(n.reactivityKeys));
	} : t, n);
	return aX((t) => {
		t.get(a);
		let n = t.self(), i = t.get(e);
		return i._tag === "Success" ? r(t, i.value) : SY(i, n);
	}, i);
}, nX = {
	...$Y,
	[ZY]: ZY
}, rX = (e) => ZY in e, iX = (e, t) => {
	let n = Object.create($Y);
	return n.keepAlive = !1, n.lazy = !0, n.read = e, n.refresh = t, n;
}, aX = (e, t, n) => {
	let r = Object.create(nX);
	return r.keepAlive = !1, r.lazy = !0, r.read = e, r.write = t, r.refresh = n, r;
};
function oX(e, t) {
	e.setSelf(t);
}
var sX = (e, t) => {
	let n = cX(e, t);
	return "~effect/reactivity/Atom" in n ? n : iX(n);
}, cX = (e, t) => {
	if (typeof e == "function" && !bO(e) && !mB(e)) {
		let n = e;
		return function(e, r) {
			let i = n(e);
			switch (typeof i) {
				case "function":
				case "object": return i === null ? i : lX in i ? fX(e, i, t, r) : uX in i ? _X(e, i, t, r) : i;
				default: return i;
			}
		};
	}
	return bO(e) ? function(n, r) {
		return fX(n, e, t, r);
	} : mB(e) ? function(n, r) {
		return _X(n, e, t, r);
	} : dX(e);
}, lX = "~effect/Effect", uX = "~effect/Stream", dX = (e) => aX(function(t) {
	return e;
}, oX), fX = (e, t, n, r) => pX(e, t, n?.initialValue === void 0 ? pY() : hY(n.initialValue), r, n?.uninterruptible);
function pX(e, t, n, r = ox(), i = !1) {
	let a = e.self();
	if (a._tag === "Some" && VY(e)) return a.value;
	let o = typeof r == "function" ? r : o_(r), s = GE();
	e.addFinalizer(() => {
		lk(o())(mX(s));
	});
	let c, l = !1, u = hX(o().pipe(lx(WE, s), lx(AY, e.registry), lx(TS, e.registry.scheduler)), t, function(t) {
		l ? e.setSelf(lY(t, e.self())) : c = lY(t, a);
	}, i);
	return l = !0, u !== void 0 && e.addFinalizer(u), c === void 0 ? a._tag === "Some" ? uY(a) : bY(n) : c;
}
var mX = (e) => GO(XE(e, PE), (e) => SD(e) ? OO : KO(NO(e), {
	log: "Unhandled",
	message: "Unhandled error in atom finalizer"
}));
function hX(e, t, n, r = !1) {
	if (AE(t)) {
		n(t);
		return;
	}
	let i = lk(e)(t);
	i.currentDispatcher?.flush();
	let a = i.pollUnsafe();
	if (a) {
		n(a);
		return;
	}
	let o = i.addObserver(n);
	function s() {
		o(), r || i.interruptUnsafe();
	}
	return s;
}
function gX(e) {
	let t = e?.memoMap ?? QY(sX(() => oD())), n = (e) => XY(t) ? e(t) : t, r = AW;
	function i(e) {
		let t = Object.create(eX);
		t.keepAlive = !1, t.lazy = !0, t.refresh = void 0, t.factory = i;
		let a = DX(iX(typeof e == "function" ? e : () => e));
		return t.layer = a, t.read = function(e) {
			let t = gD(e(a), r), i = ox();
			return pX(e, LO($O, (r) => HO(lD(t, n(e), r), (e) => (i = e, e))), pY(), () => i, !0);
		}, t;
	}
	i.memoMap = t, i.addGlobalLayer = (e) => {
		r = gD(r, hD(e, AW));
	};
	let a = QY(sX((e) => XO((t) => lD(AW, n(e), px(t, WE))).pipe(HO(px(TW)))));
	return i.withReactivity = (e) => (t) => AX(t, (n) => {
		let r = TY(n(a));
		return n.addFinalizer(r.registerUnsafe(e, () => {
			n.refresh(t);
		})), n.subscribe(t, (e) => n.setSelf(e)), n.once(t);
	}, { initialValueTarget: t }), i;
}
(/* @__PURE__ */ gX()).withReactivity;
var _X = (e, t, n, r) => vX(e, t, n?.initialValue === void 0 ? pY() : hY(n.initialValue), r);
function vX(e, t, n, r = ox()) {
	let i = e.self();
	if (i._tag === "Some" && VY(e)) return i.value;
	r = lx(r, AY, e.registry);
	let a = ek((n) => LO(cB(t.channel, n), (t) => SO({
		while: s_,
		body: () => t,
		step(t) {
			e.setSelf(hY(xS(t), { waiting: !0 }));
		}
	}))).pipe(GO((t) => (oO(t) ? d_(e.self(), zb(CY), Nb({
		onNone: () => e.setSelf(yY(new wD(), { previous: e.self() })),
		onSome: (t) => e.setSelf(hY(t))
	})) : e.setSelf(vY(t, { previous: e.self() })), OO))), o = hX(r.pipe(lx(AY, e.registry), lx(TS, e.registry.scheduler)), a, u_, !1);
	return o !== void 0 && e.addFinalizer(o), i._tag === "Some" ? uY(i) : bY(n);
}
var yX = (e, t, n = ox()) => PW(t) ? (e.addFinalizer(FW(t).pipe(TB((t) => {
	for (let n = 0; n < t.length; n++) e.setSelf(t[n]);
	return OO;
}), uk(n))), fk(n)(IW(t))) : t._tag === "Success" ? vX(e, FW(t.value), pY(!0), n) : t, bX = (e, t) => {
	function n(t, n) {
		let r = t.get(e);
		PW(r) ? dk(RW(r, n)) : mY(r) && dk(RW(r.value, n));
	}
	return aX((n) => {
		let r = n(e);
		return PW(r) || mY(r) ? t(n, r) : r;
	}, n);
}, xX = /*#__PURE__*/ Symbol.for("effect/reactivity/atom/Atom/Reset"), SX = /*#__PURE__*/ Symbol.for("effect/reactivity/atom/Atom/Interrupt");
function CX(e, t) {
	let n = QY(dX([0, void 0])), r = t?.initialValue === void 0 ? pY() : hY(t.initialValue), i = t?.concurrent ? QY(iX((e) => {
		let t = /* @__PURE__ */ new Set();
		return e.addFinalizer(() => t.forEach((e) => e.interruptUnsafe())), t;
	})) : void 0;
	function a(t, a) {
		let o = i ? t(i) : void 0;
		t.isFn = !0;
		let [s, c] = t.get(n);
		if (s === 0) return r;
		if (c === SX) return vY(xD(), { previous: t.self() });
		let l = e(c, t);
		return lX in l ? (o && (l = LO(ck(l, { startImmediately: !0 }), (e) => {
			o.add(e);
			let t = Array.from(o);
			return e.addObserver(() => o.delete(e)), HO(wR(t), (e) => e[0]);
		})), pX(t, l, r, a, !1)) : vX(t, l, r, a);
	}
	function o(e, t) {
		MX(() => {
			t === xX ? e.set(n, [0, void 0]) : t === SX ? e.set(n, [e.get(n)[0] + 1, SX]) : e.set(n, [e.get(n)[0] + 1, t]), e.refreshSelf();
		});
	}
	return [
		a,
		o,
		n
	];
}
var wX = (e, t, n, r) => LO(EB(typeof n == "function" ? n(e) : n), (n) => {
	let i = TR().context, a = SS(), o = JO(n, {
		onFailure(e) {
			return oO(e) ? bS(a) ? z({
				done: !0,
				items: a
			}) : MO(new wD("Atom.pull: no items")) : NO(e);
		},
		onSuccess(e) {
			let t;
			return r?.disableAccumulation ? t = e : (t = vS(a, e), a = t), z({
				done: !1,
				items: t
			});
		}
	}), s = /* @__PURE__ */ new Set();
	return e.addFinalizer(() => {
		for (let e of s) e();
	}), e.once(t), e.subscribe(t, () => {
		e.setSelf(uY(e.self()));
		let t;
		t = hX(i, o, (n) => {
			t && s.delete(t);
			let r = lY(n, e.self()), i = s.size > 0;
			e.setSelf(i ? bY(r) : r);
		}), t && s.add(t);
	}), o;
}), TX = (e, t) => aX(t.read, function(t, n) {
	t.set(e, t.get(e) + 1);
}), EX = typeof WeakRef > "u" || typeof FinalizationRegistry > "u" ? (e) => {
	let t = pO();
	return function(n) {
		let r = mO(t, n);
		if (r._tag === "Some") return r.value;
		let i = e(n);
		return _O(t, n, i), i;
	};
} : (e) => {
	let t = pO(), n = new FinalizationRegistry((e) => {
		let n = mO(t, e);
		n._tag === "Some" && n.value.deref() === void 0 && yO(t, e);
	});
	return function(r) {
		let i = mO(t, r).pipe(Bb((e) => e.deref()));
		if (i._tag === "Some") return i.value;
		let a = e(r);
		return _O(t, r, new WeakRef(a)), n.register(a, r), a;
	};
}, DX = (e) => Object.assign(Object.create(Object.getPrototypeOf(e)), {
	...e,
	keepAlive: !0
}), OX = /*#__PURE__*/ R(2, (e, t) => Object.assign(Object.create(Object.getPrototypeOf(e)), {
	...e,
	label: kX(t, Gv() === 0 ? void 0 : /* @__PURE__ */ Error())
}));
function kX(e, t) {
	let n = [e, ""];
	if (t === void 0) return n;
	let r = "";
	return Object.defineProperty(n, 1, {
		configurable: !0,
		enumerable: !0,
		get: () => (t !== void 0 && (r = t.stack?.split("\n")[5] ?? "", t = void 0), r)
	}), n;
}
var AX = /*#__PURE__*/ R((e) => XY(e[0]), (e, t, n) => {
	let r = (t) => t(e), i = QY(rX(e) ? aX((n) => t(n, e), function(t, n) {
		t.set(e, n);
	}, r) : iX((n) => t(n, e), r));
	return n?.initialValueTarget && (i.initialValueTarget = jX(n.initialValueTarget)), i;
}), jX = (e) => {
	let t = e;
	for (; t.initialValueTarget;) t = t.initialValueTarget;
	return t;
}, MX = qY, NX = "~effect-atom/atom/Atom/ServerValue", PX = /*#__PURE__*/ R(2, (e, t) => "~effect-atom/atom/Atom/ServerValue" in e ? e[NX]((e) => t.get(e)) : t.get(e)), FX = /* @__PURE__ */ te(((e) => {
	function t(e, t) {
		var n = e.length;
		e.push(t);
		a: for (; 0 < n;) {
			var r = n - 1 >>> 1, a = e[r];
			if (0 < i(a, t)) e[r] = t, e[n] = a, n = r;
			else break a;
		}
	}
	function n(e) {
		return e.length === 0 ? null : e[0];
	}
	function r(e) {
		if (e.length === 0) return null;
		var t = e[0], n = e.pop();
		if (n !== t) {
			e[0] = n;
			a: for (var r = 0, a = e.length, o = a >>> 1; r < o;) {
				var s = 2 * (r + 1) - 1, c = e[s], l = s + 1, u = e[l];
				if (0 > i(c, n)) l < a && 0 > i(u, c) ? (e[r] = u, e[l] = n, r = l) : (e[r] = c, e[s] = n, r = s);
				else if (l < a && 0 > i(u, n)) e[r] = u, e[l] = n, r = l;
				else break a;
			}
		}
		return t;
	}
	function i(e, t) {
		var n = e.sortIndex - t.sortIndex;
		return n === 0 ? e.id - t.id : n;
	}
	if (e.unstable_now = void 0, typeof performance == "object" && typeof performance.now == "function") {
		var a = performance;
		e.unstable_now = function() {
			return a.now();
		};
	} else {
		var o = Date, s = o.now();
		e.unstable_now = function() {
			return o.now() - s;
		};
	}
	var c = [], l = [], u = 1, d = null, f = 3, p = !1, m = !1, h = !1, g = !1, _ = typeof setTimeout == "function" ? setTimeout : null, v = typeof clearTimeout == "function" ? clearTimeout : null, y = typeof setImmediate < "u" ? setImmediate : null;
	function b(e) {
		for (var i = n(l); i !== null;) {
			if (i.callback === null) r(l);
			else if (i.startTime <= e) r(l), i.sortIndex = i.expirationTime, t(c, i);
			else break;
			i = n(l);
		}
	}
	function x(e) {
		if (h = !1, b(e), !m) {
			if (n(c) !== null) m = !0, S || (S = !0, O());
			else {
				var t = n(l);
				t !== null && A(x, t.startTime - e);
			}
		}
	}
	var S = !1, C = -1, w = 5, T = -1;
	function E() {
		return g ? !0 : !(e.unstable_now() - T < w);
	}
	function D() {
		if (g = !1, S) {
			var t = e.unstable_now();
			T = t;
			var i = !0;
			try {
				a: {
					m = !1, h && (h = !1, v(C), C = -1), p = !0;
					var a = f;
					try {
						b: {
							for (b(t), d = n(c); d !== null && !(d.expirationTime > t && E());) {
								var o = d.callback;
								if (typeof o == "function") {
									d.callback = null, f = d.priorityLevel;
									var s = o(d.expirationTime <= t);
									if (t = e.unstable_now(), typeof s == "function") {
										d.callback = s, b(t), i = !0;
										break b;
									}
									d === n(c) && r(c), b(t);
								} else r(c);
								d = n(c);
							}
							if (d !== null) i = !0;
							else {
								var u = n(l);
								u !== null && A(x, u.startTime - t), i = !1;
							}
						}
						break a;
					} finally {
						d = null, f = a, p = !1;
					}
					i = void 0;
				}
			} finally {
				i ? O() : S = !1;
			}
		}
	}
	var O;
	if (typeof y == "function") O = function() {
		y(D);
	};
	else if (typeof MessageChannel < "u") {
		var k = new MessageChannel(), ee = k.port2;
		k.port1.onmessage = D, O = function() {
			ee.postMessage(null);
		};
	} else O = function() {
		_(D, 0);
	};
	function A(t, n) {
		C = _(function() {
			t(e.unstable_now());
		}, n);
	}
	e.unstable_IdlePriority = 5, e.unstable_ImmediatePriority = 1, e.unstable_LowPriority = 4, e.unstable_NormalPriority = 3, e.unstable_Profiling = null, e.unstable_UserBlockingPriority = 2, e.unstable_cancelCallback = function(e) {
		e.callback = null;
	}, e.unstable_forceFrameRate = function(e) {
		0 > e || 125 < e ? console.error("forceFrameRate takes a positive int between 0 and 125, forcing frame rates higher than 125 fps is not supported") : w = 0 < e ? Math.floor(1e3 / e) : 5;
	}, e.unstable_getCurrentPriorityLevel = function() {
		return f;
	}, e.unstable_next = function(e) {
		switch (f) {
			case 1:
			case 2:
			case 3:
				var t = 3;
				break;
			default: t = f;
		}
		var n = f;
		f = t;
		try {
			return e();
		} finally {
			f = n;
		}
	}, e.unstable_requestPaint = function() {
		g = !0;
	}, e.unstable_runWithPriority = function(e, t) {
		switch (e) {
			case 1:
			case 2:
			case 3:
			case 4:
			case 5: break;
			default: e = 3;
		}
		var n = f;
		f = e;
		try {
			return t();
		} finally {
			f = n;
		}
	}, e.unstable_scheduleCallback = function(r, i, a) {
		var o = e.unstable_now();
		switch (typeof a == "object" && a ? (a = a.delay, a = typeof a == "number" && 0 < a ? o + a : o) : a = o, r) {
			case 1:
				var s = -1;
				break;
			case 2:
				s = 250;
				break;
			case 5:
				s = 1073741823;
				break;
			case 4:
				s = 1e4;
				break;
			default: s = 5e3;
		}
		return s = a + s, r = {
			id: u++,
			callback: i,
			priorityLevel: r,
			startTime: a,
			expirationTime: s,
			sortIndex: -1
		}, a > o ? (r.sortIndex = a, t(l, r), n(c) === null && r === n(l) && (h ? (v(C), C = -1) : h = !0, A(x, a - o))) : (r.sortIndex = s, t(c, r), m || p || (m = !0, S || (S = !0, O()))), r;
	}, e.unstable_shouldYield = E, e.unstable_wrapCallback = function(e) {
		var t = f;
		return function() {
			var n = f;
			f = t;
			try {
				return e.apply(this, arguments);
			} finally {
				f = n;
			}
		};
	};
})), IX = /* @__PURE__ */ ne((/* @__PURE__ */ te(((e, t) => {
	t.exports = FX();
})))(), 1);
function LX(e) {
	let t = IX.unstable_scheduleCallback(4, e);
	return () => IX.unstable_cancelCallback(t);
}
var RX = /*#__PURE__*/ i.createContext(/*#__PURE__*/ kY({
	scheduleTask: LX,
	defaultIdleTTL: 400
})), zX = /*#__PURE__*/ new WeakMap(), BX = 0, VX = /*#__PURE__*/ new Set();
function HX(e) {
	BX++;
	try {
		return e();
	} finally {
		BX--;
	}
}
function UX(e) {
	if (BX === 0) return e();
	VX.size === 0 && queueMicrotask(WX), VX.add(e);
}
function WX() {
	for (let e of VX) VX.delete(e), e();
}
function GX(e, t) {
	let n = zX.get(e);
	n === void 0 && (n = /* @__PURE__ */ new WeakMap(), zX.set(e, n));
	let r = n.get(t);
	if (r !== void 0) return r;
	let i = 0, a, o = {
		subscribe(n) {
			i++;
			let r = e.subscribe(t, () => UX(n));
			return () => {
				i--, VX.delete(n), r();
			};
		},
		snapshot() {
			return HX(() => e.get(t));
		},
		getServerSnapshot() {
			return (i === 0 || a === void 0) && (a = { value: HX(() => PX(t, e)) }), a.value;
		}
	};
	return n.set(t, o), o;
}
function KX(e, t) {
	let n = GX(e, t);
	return i.useEffect(WX), i.useSyncExternalStore(n.subscribe, n.snapshot, n.getServerSnapshot);
}
function qX(e, t, n) {
	let r = GX(e, t), a = i.useMemo(() => {
		let e;
		return (t) => (e !== void 0 && Object.is(e.source, t) || (e = {
			source: t,
			value: n(t)
		}), e.value);
	}, [n]);
	return i.useEffect(WX), i.useSyncExternalStore(r.subscribe, () => a(r.snapshot()), () => a(r.getServerSnapshot()));
}
var JX = (e, t) => {
	let n = i.useContext(RX);
	return t ? qX(n, e, t) : KX(n, e);
}, YX = {
	version: "2026-11-27.1",
	provider: "Atum",
	backend: "OpenRouter",
	shortlist: [
		{
			alias: "nguyet-thuc",
			model: "openai/gpt-6-luna",
			name: "GPT-6 Luna"
		},
		{
			alias: "nhat-thuc",
			model: "openai/gpt-6.1-terra",
			name: "GPT-6.1 Terra"
		},
		{
			alias: "sonnet",
			model: "anthropic/claude-sonnet-5.5",
			name: "Sonnet 5.5"
		}
	],
	showMore: [
		{
			alias: "opus",
			model: "anthropic/claude-opus-5.5",
			name: "Opus 5.5"
		},
		{
			alias: "gemini-pro",
			model: "google/gemini-3.1-pro-preview",
			name: "Gemini 3.1 Pro Preview"
		},
		{
			alias: "grok",
			model: "x-ai/grok-4.7",
			name: "Grok 4.7"
		},
		{
			alias: "kimi",
			model: "moonshotai/kimi-k3.1-pro",
			name: "Kimi K3.1 Pro"
		},
		{
			alias: "qwen",
			model: "qwen/qwen3.8-2.4t-a95b",
			name: "Qwen 3.8 2.4T A95B"
		},
		{
			alias: "deepseek",
			model: "deepseek/deepseek-v4.1-flash-1017",
			name: "DeepSeek V4.1 Flash"
		},
		{
			alias: "glm-plus",
			model: "z-ai/glm-5.3-flashx",
			name: "GLM 5.3 FlashX"
		},
		{
			alias: "gemini",
			model: "google/gemini-3.8-flash",
			name: "Gemini 3.8 Flash"
		},
		{
			alias: "glm",
			model: "z-ai/glm-5.3-flash",
			name: "GLM 5.3 Flash"
		}
	]
}, XX = new Map([...YX.shortlist, ...YX.showMore].map((e, t) => [e.alias, {
	...e,
	rank: t,
	isLegacy: t >= YX.shortlist.length
}]));
function ZX(e, t) {
	if (t === "acpRegistry") {
		if (e === "atum-managed") return YX.provider;
		if (e === "atum-managed-delegated") return "Atum Delegated";
	}
}
function QX(e) {
	return e.replace(/^(?:atum-managed|atum-managed-delegated):/u, "");
}
function $X(e) {
	return e.flatMap((e) => {
		if (e.isCustom) return [{
			model: e,
			rank: XX.size
		}];
		let t = XX.get(QX(e.slug));
		if (!t) return [];
		let { subProvider: n, ...r } = e;
		return [{
			model: {
				...r,
				name: t.name,
				shortName: t.name,
				isLegacy: t.isLegacy
			},
			rank: t.rank
		}];
	}).sort((e, t) => e.rank - t.rank).map(({ model: e }) => e);
}
// ../provider-core/src/client.ts
function eZ(e) {
	return e;
}
function tZ(e) {
	let t = /* @__PURE__ */ new Map();
	for (let n of e) {
		if (t.has(n.driverKind)) throw Error(`Provider driver '${n.driverKind}' is defined more than once.`);
		t.set(n.driverKind, n);
	}
	return {
		definitions: e,
		get: (e) => e === void 0 ? void 0 : t.get(e)
	};
}
// ../provider-acp-registry/src/settings.ts
var nZ = q([
	"auto",
	"binary",
	"npx",
	"uvx"
]), rZ = SK({
	source: q(["registry", "local"]).pipe(Y(z("registry")), JP({
		title: "ACP source",
		providerSettingsForm: {
			control: "select",
			options: [{
				value: "registry",
				label: "ACP Registry"
			}, {
				value: "local",
				label: "Local command"
			}]
		}
	})),
	enabled: W.pipe(Y(z(!0)), JP({ providerSettingsForm: { hidden: !0 } })),
	agentId: NI.pipe(Y(z("")), JP({
		title: "Registry agent ID",
		description: "Agent identifier from the official ACP Registry, for example 'devin'.",
		providerSettingsForm: {
			placeholder: "devin",
			clearWhenEmpty: "persist"
		}
	})),
	commandPath: NI.pipe(Y(z("")), JP({
		title: "Executable override",
		description: "Executable on this environment. For registry agents, this overrides the distribution executable while keeping its arguments and environment.",
		providerSettingsForm: {
			placeholder: "Registry default",
			clearWhenEmpty: "omit"
		}
	})),
	commandArgs: K(U).pipe(Y(z([])), JP({ providerSettingsForm: { hidden: !0 } })),
	authMethodId: NI.pipe(Y(z("")), JP({
		title: "Authentication method",
		description: "Optional ACP authentication method ID. By default, the first agent-managed method is selected.",
		providerSettingsForm: {
			placeholder: "auto",
			clearWhenEmpty: "omit"
		}
	})),
	distribution: nZ.pipe(Y(z("auto")), JP({ providerSettingsForm: { hidden: !0 } })),
	customModels: K(WL).pipe(Y(z([])), JP({ providerSettingsForm: { hidden: !0 } }))
}, { order: [
	"source",
	"agentId",
	"commandPath",
	"authMethodId"
] }), iZ = eZ({
	driverKind: OL.make("acpRegistry"),
	label: "ACP Registry",
	settingsSchema: rZ,
	hasDefaultInstance: !1,
	icon: {
		viewBox: "0 0 576 220",
		fill: {
			light: "#000000",
			dark: "#FFFFFF"
		},
		paths: [{ d: "M568.003 115.821L517.278 27.9661C507.183 10.4816 489.084 0.0227367 468.894 0.0227367C448.727 0.0227367 430.674 10.4361 420.556 27.8752L343.251 161.749H242.755C236.23 161.749 230.386 158.384 227.135 152.745C223.861 147.106 223.861 140.376 227.135 134.715L277.861 46.8603C281.112 41.2216 286.955 37.8338 293.481 37.8338C300.006 37.8338 305.827 41.1988 309.101 46.8603L312.125 52.0897C313.353 54.2042 315.604 55.5002 318.036 55.5002C320.469 55.5002 322.743 54.1815 323.948 52.067L337.385 28.5118C338.795 26.0335 338.522 22.9413 336.703 20.7586C325.699 7.57131 309.874 0 293.322 0C292.662 0 292.003 0 291.321 0.0454733C272.04 0.75031 254.76 11.1864 245.074 27.9434L200.215 105.657L155.81 29.1484C145.465 11.2092 126.594 0.0227367 106.608 0.0227367C105.949 0.0227367 105.289 0.0227367 104.607 0.06821C85.3265 0.773047 68.0467 11.2092 58.3608 27.9661L7.65806 115.821C-6.25678 139.899 -0.868187 168.82 21.05 187.759C29.8945 195.422 41.6039 199.628 54.0181 199.628H148.648C151.081 199.628 153.332 198.332 154.56 196.217L168.52 172.026C169.748 169.911 169.748 167.319 168.52 165.205C167.292 163.09 165.041 161.794 162.608 161.794H56.0417C49.5163 161.794 43.6729 158.429 40.4216 152.79C37.1475 147.152 37.1475 140.422 40.4216 134.76L91.1471 46.9057C94.3985 41.2671 100.242 37.8793 106.767 37.8793C113.293 37.8793 119.113 41.2443 122.387 46.9057L194.826 172.526C195.031 172.89 195.258 173.208 195.531 173.526C198.76 178.665 202.83 183.485 207.786 187.782C216.631 195.444 228.34 199.651 240.754 199.651H321.424L315.581 209.769C314.353 211.883 314.353 214.475 315.581 216.59C316.809 218.704 319.059 220 321.492 220H349.436C351.868 220 354.119 218.704 355.347 216.59L364.396 200.901L367.17 196.468C367.17 196.468 367.261 196.331 367.284 196.263L453.274 46.9285C456.525 41.2898 462.369 37.902 468.894 37.902C475.42 37.902 481.263 41.2671 484.514 46.9285L535.24 134.783C538.491 140.422 538.514 147.174 535.24 152.813C531.988 158.452 526.145 161.84 519.62 161.84H418.669C416.236 161.84 413.985 163.136 412.757 165.25L398.774 189.442C397.546 191.556 397.546 194.148 398.774 196.263C400.002 198.377 402.253 199.673 404.686 199.673H518.21C539.81 199.673 559.295 188.237 569.026 169.843C578.053 152.79 577.666 132.623 567.981 115.843L568.003 115.821Z" }]
	}
}), aZ = SK({
	enabled: W.pipe(Y(z(!1)), JP({ providerSettingsForm: { hidden: !0 } })),
	binaryPath: B(NI).pipe(JP({ providerSettingsForm: { hidden: !0 } })),
	apiEndpoint: B(NI).pipe(JP({ providerSettingsForm: { hidden: !0 } })),
	customModels: K(WL).pipe(Y(z([])), JP({ providerSettingsForm: { hidden: !0 } }))
}, { order: [] }), oZ = eZ({
	driverKind: OL.make("cursor"),
	label: "Cursor",
	modelFamilies: ["Grok "],
	acpRegistryAgentIds: ["cursor"],
	settingsSchema: aZ,
	environmentFields: [{
		name: "CURSOR_API_KEY",
		label: "Cursor API key",
		description: "Optional. Overrides browser sign-in for this provider.",
		placeholder: "Paste API key",
		sensitive: !0
	}],
	icon: {
		viewBox: "0 0 466.73 532.09",
		fill: {
			light: "#26251E",
			dark: "#EDECEC"
		},
		paths: [{ d: "M457.43,125.94L244.42,2.96c-6.84-3.95-15.28-3.95-22.12,0L9.3,125.94c-5.75,3.32-9.3,9.46-9.3,16.11v247.99c0,6.65,3.55,12.79,9.3,16.11l213.01,122.98c6.84,3.95,15.28,3.95,22.12,0l213.01-122.98c5.75-3.32,9.3-9.46,9.3-16.11v-247.99c0-6.65-3.55-12.79-9.3-16.11h-.01ZM444.05,151.99l-205.63,356.16c-1.39,2.4-5.06,1.42-5.06-1.36v-233.21c0-4.66-2.49-8.97-6.53-11.31L24.87,145.67c-2.4-1.39-1.42-5.06,1.36-5.06h411.26c5.84,0,9.49,6.33,6.57,11.39h-.01Z" }]
	}
}), sZ = SK({
	enabled: W.pipe(Y(z(!1)), JP({ providerSettingsForm: { hidden: !0 } })),
	binaryPath: bK("fx").pipe(JP({
		title: "Binary path",
		description: "Path to the fx binary. All fx instances on this machine share its fx login.",
		providerSettingsForm: {
			placeholder: "fx",
			clearWhenEmpty: "omit"
		}
	})),
	customModels: K(WL).pipe(Y(z([])), JP({ providerSettingsForm: { hidden: !0 } }))
}, { order: ["binaryPath"] }), cZ = eZ({
	driverKind: OL.make("fx"),
	label: "fx",
	featured: !1,
	settingsSchema: sZ,
	icon: {
		viewBox: "166.241 0 155.861 156",
		fill: {
			light: "#0F0F0F",
			dark: "#F5F5F5"
		},
		paths: [{ d: "M237.89 0C243.18 0 249.38 1.42 253.03 3.07L255.09 4.01L250.08 18.63L247.68 17.75C244.9 16.72 241.94 15.8 238.49 15.8C234.98 15.8 232.79 16.56 231.08 18.32C229.23 20.23 227.63 23.64 226.23 29.76L226.23 29.76L226.23 29.76L225.14 34.85H241.67L260.43 34.95L260.69 34.95L260.84 35.17L278.85 61.63L296.74 34.95H320.87L291.68 76.74L322.1 119.75H299.33L299.18 119.55L241.14 40.48L239.35 49.4H222.07L205.69 127.21C203.93 135.71 201.19 142.84 196.78 147.87C192.27 153.01 186.2 155.75 178.34 155.75C174.18 155.75 170.75 155.11 167.91 154.11L166.24 153.52V137.18L166.9 137.4L169.53 138.28C172.18 139.16 174.41 139.8 177.14 139.8C178.53 139.8 179.7 139.53 180.73 138.98C181.76 138.43 182.68 137.6 183.52 136.44C185.3 133.99 186.72 130.13 187.9 124.67L203.76 49.4H189.87L191.76 39.44L192.04 39.35L206.82 34.47L208.15 28.64C210.52 18.21 213.77 10.94 218.71 6.32C223.74 1.61 230.13 0 237.89 0ZM273.99 99.08L260.07 120.25H234.54L261 82.02L273.99 99.08Z" }]
	}
}), lZ = SK({
	enabled: W.pipe(Y(z(!1)), JP({ providerSettingsForm: { hidden: !0 } })),
	binaryPath: bK("grok").pipe(JP({
		title: "Binary path",
		description: "Path to the Grok CLI binary.",
		providerSettingsForm: {
			placeholder: "grok",
			clearWhenEmpty: "omit"
		}
	})),
	customModels: K(WL).pipe(Y(z([])), JP({ providerSettingsForm: { hidden: !0 } }))
}, { order: ["binaryPath"] }), uZ = eZ({
	driverKind: OL.make("grok"),
	label: "Grok",
	modelFamilies: ["Grok "],
	acpRegistryAgentIds: ["grok-build"],
	settingsSchema: lZ,
	icon: {
		viewBox: "0 0 24 24",
		fill: {
			light: "#0F0F0F",
			dark: "#F5F5F5"
		},
		paths: [{ d: "M9.26905 15.284L17.2479 9.36086C17.6391 9.07047 18.1981 9.18374 18.3845 9.63478C19.3655 12.0135 18.9272 14.8721 16.9755 16.8349C15.0238 18.7976 12.3082 19.228 9.8261 18.2477L7.1146 19.5102C11.0037 22.1834 15.7263 21.5223 18.6774 18.5525C21.0182 16.1985 21.7432 12.9897 21.0653 10.0961L21.0714 10.1023C20.0884 5.85143 21.3131 4.15233 23.8218 0.677913C23.8812 0.595532 23.9406 0.513151 24 0.428711L20.6987 3.74866V3.73836L9.267 15.2861" }, { d: "M7.62249 16.7237C4.83113 14.0422 5.3124 9.89222 7.69417 7.49905C9.45541 5.72786 12.341 5.00497 14.86 6.06768L17.5653 4.81138C17.0779 4.45714 16.4533 4.07613 15.7365 3.80839C12.4966 2.46764 8.6178 3.13492 5.98413 5.78141C3.45081 8.32904 2.65415 12.2463 4.02219 15.5889C5.04412 18.0871 3.36889 19.8541 1.68137 21.6377C1.08337 22.2699 0.483318 22.9022 0 23.5716L7.62045 16.7257" }]
	}
}), dZ = SK({
	enabled: W.pipe(Y(z(!1)), JP({ providerSettingsForm: { hidden: !0 } })),
	binaryPath: bK("kiro-cli").pipe(JP({
		title: "Binary path",
		description: "Path to the Kiro CLI binary.",
		providerSettingsForm: {
			placeholder: "kiro-cli",
			clearWhenEmpty: "omit"
		}
	})),
	customModels: K(WL).pipe(Y(z([])), JP({ providerSettingsForm: { hidden: !0 } }))
}, { order: ["binaryPath"] }), fZ = "M260 0H940A260 260 0 0 1 1200 260V940A260 260 0 0 1 940 1200H260A260 260 0 0 1 0 940V260A260 260 0 0 1 260 0Z", pZ = "M398.554 818.914C316.315 1001.03 491.477 1046.74 620.672 940.156C658.687 1059.66 801.052 970.473 852.234 877.795C964.787 673.567 919.318 465.357 907.64 422.374C827.637 129.443 427.623 128.946 358.8 423.865C342.651 475.544 342.402 534.18 333.458 595.051C328.986 625.86 325.507 645.488 313.83 677.785C306.873 696.424 297.68 712.819 282.773 740.645C259.915 783.881 269.604 867.113 387.87 823.883L399.051 818.914H398.554Z", mZ = "M636.123 549.353C603.328 549.353 598.359 510.097 598.359 486.742C598.359 465.623 602.086 448.977 609.293 438.293C615.504 428.852 624.697 424.131 636.123 424.131C647.555 424.131 657.492 428.852 664.447 438.541C672.398 449.474 676.623 466.12 676.623 486.742C676.623 525.998 661.471 549.353 636.375 549.353H636.123Z", hZ = "M771.24 549.353C738.445 549.353 733.477 510.097 733.477 486.742C733.477 465.623 737.203 448.977 744.41 438.293C750.621 428.852 759.814 424.131 771.24 424.131C782.672 424.131 792.609 428.852 799.564 438.541C807.516 449.474 811.74 466.12 811.74 486.742C811.74 525.998 796.588 549.353 771.492 549.353H771.24Z", gZ = {
	light: "#FFFFFF",
	dark: "#FFFFFF"
}, _Z = {
	light: "#000000",
	dark: "#000000"
}, vZ = eZ({
	driverKind: OL.make("kiro"),
	label: "Kiro",
	featured: !1,
	badgeLabel: "Early Access",
	settingsSchema: dZ,
	environmentFields: [{
		name: "KIRO_API_KEY",
		label: "Kiro API key",
		description: "Optional. Signs in without `kiro-cli login` (Kiro Pro and above).",
		placeholder: "Paste API key",
		sensitive: !0
	}],
	icon: {
		viewBox: "0 0 1200 1200",
		fill: {
			light: "#9046FF",
			dark: "#9046FF"
		},
		paths: [
			{
				d: `${fZ}${pZ}${mZ}${hZ}`,
				fillRule: "evenodd"
			},
			{
				d: pZ,
				fill: gZ
			},
			{
				d: mZ,
				fill: _Z
			},
			{
				d: hZ,
				fill: _Z
			}
		]
	}
}), yZ = SK({
	enabled: W.pipe(Y(z(!1)), JP({ providerSettingsForm: { hidden: !0 } })),
	binaryPath: bK("muse").pipe(JP({
		title: "Binary path",
		description: "Path to the Muse Code binary on this environment. Sign in with muse login on that host.",
		providerSettingsForm: {
			placeholder: "muse",
			clearWhenEmpty: "omit"
		}
	})),
	customModels: K(WL).pipe(Y(z([])), JP({ providerSettingsForm: { hidden: !0 } }))
}, { order: ["binaryPath"] }), bZ = eZ({
	driverKind: OL.make("muse"),
	label: "Muse Code",
	modelFamilies: ["Muse "],
	settingsSchema: yZ,
	icon: {
		viewBox: "0 0 287.56 191",
		fill: {
			light: "#0081fb",
			dark: "#0081fb"
		},
		paths: [
			{ d: "m31.06,125.96c0,10.98 2.41,19.41 5.56,24.51 4.13,6.68 10.29,9.51 16.57,9.51 8.1,0 15.51-2.01 29.79-21.76 11.44-15.83 24.92-38.05 33.99-51.98l15.36-23.6c10.67-16.39 23.02-34.61 37.18-46.96 11.56-10.08 24.03-15.68 36.58-15.68 21.07,0 41.14,12.21 56.5,35.11 16.81,25.08 24.97,56.67 24.97,89.27 0,19.38-3.82,33.62-10.32,44.87-6.28,10.88-18.52,21.75-39.11,21.75l0-31.02c17.63,0 22.03-16.2 22.03-34.74 0-26.42-6.16-55.74-19.73-76.69-9.63-14.86-22.11-23.94-35.84-23.94-14.85,0-26.8,11.2-40.23,31.17-7.14,10.61-14.47,23.54-22.7,38.13l-9.06,16.05c-18.2,32.27-22.81,39.62-31.91,51.75-15.95,21.24-29.57,29.29-47.5,29.29-21.27,0-34.72-9.21-43.05-23.09-6.8-11.31-10.14-26.15-10.14-43.06z" },
			{
				d: "m24.49,37.3c14.24-21.95 34.79-37.3 58.36-37.3 13.65,0 27.22,4.04 41.39,15.61 15.5,12.65 32.02,33.48 52.63,67.81l7.39,12.32c17.84,29.72 27.99,45.01 33.93,52.22 7.64,9.26 12.99,12.02 19.94,12.02 17.63,0 22.03-16.2 22.03-34.74l27.4-.86c0,19.38-3.82,33.62-10.32,44.87-6.28,10.88-18.52,21.75-39.11,21.75-12.8,0-24.14-2.78-36.68-14.61-9.64-9.08-20.91-25.21-29.58-39.71l-25.79-43.08c-12.94-21.62-24.81-37.74-31.68-45.04-7.39-7.85-16.89-17.33-32.05-17.33-12.27,0-22.69,8.61-31.41,21.78z",
				gradient: {
					x1: 61,
					y1: 117,
					x2: 259,
					y2: 127,
					stops: [
						{
							offset: 0,
							color: "#0064e1"
						},
						{
							offset: .4,
							color: "#0064e1"
						},
						{
							offset: .83,
							color: "#0073ee"
						},
						{
							offset: 1,
							color: "#0082fb"
						}
					]
				}
			},
			{
				d: "m82.35,31.23c-12.27,0-22.69,8.61-31.41,21.78-12.33,18.61-19.88,46.33-19.88,72.95 0,10.98 2.41,19.41 5.56,24.51l-26.48,17.44c-6.8-11.31-10.14-26.15-10.14-43.06 0-30.75 8.44-62.8 24.49-87.55 14.24-21.95 34.79-37.3 58.36-37.3z",
				gradient: {
					x1: 45,
					y1: 139,
					x2: 45,
					y2: 66,
					stops: [{
						offset: 0,
						color: "#0082fb"
					}, {
						offset: 1,
						color: "#0064e0"
					}]
				}
			}
		]
	}
}), xZ = SK({
	enabled: W.pipe(Y(z(!1)), JP({ providerSettingsForm: { hidden: !0 } })),
	binaryPath: bK("opencode").pipe(JP({
		title: "Binary path",
		description: "Path to the OpenCode binary.",
		providerSettingsForm: {
			placeholder: "opencode",
			clearWhenEmpty: "omit"
		}
	})),
	serverUrl: NI.pipe(Y(z("")), JP({
		title: "Server URL",
		description: "Leave blank to let Atum spawn the server when needed.",
		providerSettingsForm: {
			placeholder: "http://127.0.0.1:4096",
			clearWhenEmpty: "omit"
		}
	})),
	serverPassword: gU.pipe(xK, Y(z("")), JP({
		title: "Server password",
		description: "Stored separately on the host.",
		providerSettingsForm: {
			control: "password",
			placeholder: "Optional",
			clearWhenEmpty: "omit"
		}
	})),
	customModels: K(WL).pipe(Y(z([])), JP({ providerSettingsForm: { hidden: !0 } }))
}, { order: [
	"binaryPath",
	"serverUrl",
	"serverPassword"
] }), SZ = eZ({
	driverKind: OL.make("opencode"),
	label: "OpenCode",
	acpRegistryAgentIds: ["opencode", "opencode-v2"],
	settingsSchema: xZ,
	icon: {
		viewBox: "0 0 32 40",
		fill: {
			light: "#211E1E",
			dark: "#F1ECEC"
		},
		paths: [{
			d: "M24 32H8V16H24V32Z",
			fill: {
				light: "#CFCECD",
				dark: "#4B4646"
			}
		}, { d: "M24 8H8V32H24V8ZM32 40H0V0H32V40Z" }]
	}
}), CZ = SK({
	enabled: W.pipe(Y(z(!1)), JP({ providerSettingsForm: { hidden: !0 } })),
	binaryPath: bK("pi").pipe(JP({
		title: "Binary path",
		description: "Path to the Pi coding agent binary.",
		providerSettingsForm: {
			placeholder: "pi",
			clearWhenEmpty: "omit"
		}
	})),
	launchArgs: NI.pipe(Y(z("")), JP({
		title: "Launch arguments",
		description: "Additional CLI arguments passed to pi --mode rpc on session start.",
		providerSettingsForm: { clearWhenEmpty: "omit" }
	})),
	customModels: K(WL).pipe(Y(z([])), JP({ providerSettingsForm: { hidden: !0 } }))
}, { order: ["binaryPath", "launchArgs"] }), wZ = eZ({
	driverKind: OL.make("pi"),
	label: "Pi",
	acpRegistryAgentIds: ["pi-acp"],
	settingsSchema: CZ,
	icon: {
		viewBox: "165.29 165.29 469.43 469.43",
		fill: {
			light: "#0F0F0F",
			dark: "#F5F5F5"
		},
		paths: [{
			d: "M165.29 165.29H517.36V400H400V517.36H282.65V634.72H165.29ZM282.65 282.65V400H400V282.65Z",
			fillRule: "evenodd"
		}, { d: "M517.36 400H634.72V634.72H517.36Z" }]
	}
}), TZ = tZ([
	{
		driverKind: OL.make("codex"),
		label: "Codex",
		modelFamilies: ["GPT-", "GPT "],
		acpRegistryAgentIds: ["codex-acp"],
		settingsSchema: CK
	},
	{
		driverKind: OL.make("claudeAgent"),
		label: "Claude",
		modelFamilies: ["Claude "],
		acpRegistryAgentIds: ["claude-acp"],
		settingsSchema: AK
	},
	oZ,
	uZ,
	cZ,
	SZ,
	{
		driverKind: OL.make("antigravity"),
		label: "Antigravity",
		modelFamilies: ["Gemini "],
		acpRegistryAgentIds: ["antigravity-acp"],
		settingsSchema: NK
	},
	vZ,
	bZ,
	wZ,
	iZ
]);
// ../../node_modules/.pnpm/@base-ui+utils@0.5.0_@types+react@19.3.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/utils/useControlled.mjs
function EZ({ controlled: e, default: t, name: n, state: r = "value" }) {
	let { current: a } = i.useRef(e !== void 0), [o, s] = i.useState(() => t);
	return [a && e !== void 0 ? e : o, i.useCallback((e) => {
		a || s(e);
	}, [])];
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/internals/composite/root/CompositeRootContext.mjs
var DZ = /*#__PURE__*/ i.createContext(void 0);
function OZ(e = !1) {
	let t = i.useContext(DZ);
	if (t === void 0 && !e) throw Error(Fl(16));
	return t;
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/utils/useFocusableWhenDisabled.mjs
function kZ(e) {
	let { focusableWhenDisabled: t, disabled: n, composite: r = !1, tabIndex: a = 0, isNativeButton: o } = e, s = r && t !== !1, c = r && t === !1;
	return { props: i.useMemo(() => {
		let e = { onKeyDown(e) {
			n && t && e.key !== "Tab" && e.preventDefault();
		} };
		return r || (e.tabIndex = a, !o && n && (e.tabIndex = t ? a : -1)), (o && (t || s) || !o && n) && (e["aria-disabled"] = n), o && (!t || c) && (e.disabled = n), e;
	}, [
		r,
		n,
		t,
		s,
		c,
		o,
		a
	]) };
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/utils/dispatchClickWithModifiers.mjs
function AZ(e, t, { detail: n = 0, pointerType: r = "" } = {}) {
	e.dispatchEvent(new (lu(e)).PointerEvent("click", {
		bubbles: !0,
		cancelable: !0,
		composed: !0,
		detail: n,
		pointerType: r,
		shiftKey: t.shiftKey,
		ctrlKey: t.ctrlKey,
		altKey: t.altKey,
		metaKey: t.metaKey
	}));
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/internals/use-button/useButton.mjs
function jZ(e = {}) {
	let { disabled: t = !1, focusableWhenDisabled: n, tabIndex: r = 0, native: a = !0, composite: o } = e, s = i.useRef(null), c = OZ(!0), l = o ?? c !== void 0, { props: u } = kZ({
		focusableWhenDisabled: n,
		disabled: t,
		composite: l,
		tabIndex: r,
		isNativeButton: a
	}), d = i.useCallback(() => {
		let e = s.current;
		MZ(e) && l && t && u.disabled === void 0 && e.disabled && (e.disabled = !1);
	}, [
		t,
		u.disabled,
		l
	]);
	return I(d, [d]), {
		getButtonProps: i.useCallback((e = {}) => {
			let { onClick: n, onMouseDown: r, onKeyUp: i, onKeyDown: o, onPointerDown: s, ...c } = e;
			return hp({
				onClick(e) {
					t ? e.preventDefault() : n?.(e);
				},
				onMouseDown(e) {
					t || r?.(e);
				},
				onKeyDown(e) {
					if (t || (Tp(e), o?.(e), e.baseUIHandlerPrevented)) return;
					let n = e.target === e.currentTarget, r = e.currentTarget, i = MZ(r), s = !a && NZ(r), c = n && (a ? i : !s), u = e.key === "Enter", d = e.key === " ", f = r.getAttribute("role"), p = f?.startsWith("menuitem") || f === "option" || f === "gridcell";
					if (n && l && d) {
						if (e.defaultPrevented && p) return;
						e.preventDefault(), (!a || i) && (e.preventBaseUIHandler(), AZ(r, e));
					} else !c || a || !d && !u ? n && s && d && e.preventDefault() : e.defaultPrevented || (e.preventDefault(), u && (e.preventBaseUIHandler(), AZ(r, e)));
				},
				onKeyUp(e) {
					t || (Tp(e), i?.(e), e.target === e.currentTarget && a && l && MZ(e.currentTarget) && e.key === " " ? e.preventDefault() : e.baseUIHandlerPrevented || e.target !== e.currentTarget || a || l || e.defaultPrevented || e.key !== " " || (e.preventBaseUIHandler(), AZ(e.currentTarget, e)));
				},
				onPointerDown(e) {
					t ? e.preventDefault() : s?.(e);
				}
			}, a ? { type: "button" } : { role: "button" }, u, c);
		}, [
			t,
			u,
			l,
			a
		]),
		buttonRef: L((e) => {
			s.current = e, d();
		})
	};
}
function MZ(e) {
	return pu(e) && e.tagName === "BUTTON";
}
function NZ(e) {
	return pu(e) && e.tagName === "A" && !!e.href;
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/internals/composite/list/CompositeListContext.mjs
var PZ = /*#__PURE__*/ i.createContext({
	register: () => {},
	unregister: () => {},
	subscribeMapChange: () => () => {},
	nextIndexRef: { current: 0 }
});
function FZ() {
	return i.useContext(PZ);
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/internals/composite/list/useCompositeListItem.mjs
function IZ(e = {}) {
	let { guess: t, label: n, metadata: r, textRef: a, index: o } = e, { register: s, unregister: c, subscribeMapChange: l, nextIndexRef: u } = FZ(), d = i.useRef(-1), [f, p] = i.useState(o == null && t ? () => {
		if (d.current === -1) {
			let e = u.current;
			u.current += 1, d.current = e;
		}
		return d.current;
	} : -1), m = o ?? f, h = i.useRef(null), g = i.useCallback((e) => {
		let t = h.current;
		t && c(t), h.current = e, e && s(e, {
			metadata: r ?? null,
			index: o ?? null,
			label: n,
			textRef: a
		});
	}, [
		o,
		s,
		c,
		r,
		n,
		a
	]);
	return I(() => {
		if (o == null) return l((e) => {
			let t = h.current ? e.get(h.current)?.index : null;
			t != null && p(t);
		});
	}, [o, l]), {
		ref: g,
		index: m
	};
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/toolbar/root/ToolbarRootContext.mjs
var LZ = /*#__PURE__*/ i.createContext(void 0);
function RZ(e) {
	let t = i.useContext(LZ);
	if (t === void 0 && !e) throw Error(Fl(69));
	return t;
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/internals/composite/composite.mjs
var zZ = "ArrowUp", BZ = "ArrowDown", VZ = "ArrowLeft", HZ = "ArrowRight", UZ = /* @__PURE__ */ new Set([
	zZ,
	BZ,
	VZ,
	HZ,
	"Home",
	"End"
]), WZ = [
	"Shift",
	"Control",
	"Alt",
	"Meta"
];
function GZ(e) {
	return pu(e) && e.tagName === "INPUT";
}
function KZ(e) {
	return !!(GZ(e) && e.selectionStart != null || pu(e) && e.tagName === "TEXTAREA");
}
function qZ(e, t, n, r) {
	if (!e || !t || !t.scrollTo) return;
	let i = e.scrollLeft, a = e.scrollTop, o = e.clientWidth < e.scrollWidth, s = e.clientHeight < e.scrollHeight;
	if (o && r !== "vertical") {
		let r = JZ(e, t, "left"), a = YZ(e), o = YZ(t);
		n === "ltr" && (r + t.offsetWidth + o.scrollMarginRight > e.scrollLeft + e.clientWidth - a.scrollPaddingRight ? i = r + t.offsetWidth + o.scrollMarginRight - e.clientWidth + a.scrollPaddingRight : r - o.scrollMarginLeft < e.scrollLeft + a.scrollPaddingLeft && (i = r - o.scrollMarginLeft - a.scrollPaddingLeft)), n === "rtl" && (r - o.scrollMarginLeft < e.scrollLeft + a.scrollPaddingLeft ? i = r - o.scrollMarginLeft - a.scrollPaddingLeft : r + t.offsetWidth + o.scrollMarginRight > e.scrollLeft + e.clientWidth - a.scrollPaddingRight && (i = r + t.offsetWidth + o.scrollMarginRight - e.clientWidth + a.scrollPaddingRight));
	}
	if (s && r !== "horizontal") {
		let n = JZ(e, t, "top"), r = YZ(e), i = YZ(t);
		n - i.scrollMarginTop < e.scrollTop + r.scrollPaddingTop ? a = n - i.scrollMarginTop - r.scrollPaddingTop : n + t.offsetHeight + i.scrollMarginBottom > e.scrollTop + e.clientHeight - r.scrollPaddingBottom && (a = n + t.offsetHeight + i.scrollMarginBottom - e.clientHeight + r.scrollPaddingBottom);
	}
	e.scrollTo({
		left: i,
		top: a,
		behavior: "auto"
	});
}
function JZ(e, t, n) {
	let r = n === "left" ? "offsetLeft" : "offsetTop", i = 0;
	for (; t.offsetParent && (i += t[r], t.offsetParent !== e);) t = t.offsetParent;
	return i;
}
function YZ(e) {
	let t = getComputedStyle(e);
	return {
		scrollMarginTop: parseFloat(t.scrollMarginTop) || 0,
		scrollMarginRight: parseFloat(t.scrollMarginRight) || 0,
		scrollMarginBottom: parseFloat(t.scrollMarginBottom) || 0,
		scrollMarginLeft: parseFloat(t.scrollMarginLeft) || 0,
		scrollPaddingTop: parseFloat(t.scrollPaddingTop) || 0,
		scrollPaddingRight: parseFloat(t.scrollPaddingRight) || 0,
		scrollPaddingBottom: parseFloat(t.scrollPaddingBottom) || 0,
		scrollPaddingLeft: parseFloat(t.scrollPaddingLeft) || 0
	};
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/internals/composite/list/CompositeList.mjs
function XZ(e) {
	let { children: t, elementsRef: r, labelsRef: a, onMapChange: o } = e, s = L(o), [, c] = i.useState(0), l = Cl(QZ).current, u = Cl(ZZ).current, d = i.useRef(0), f = i.useRef(!0), p = i.useRef(null), m = i.useRef(null), h = L(() => {
		f.current || (f.current = !0, c((e) => e + 1));
	}), g = L((e, t) => {
		u.set(e, t), h();
	}), _ = L((e) => {
		u.delete(e), h();
	}), v = L((e) => {
		let t = /* @__PURE__ */ new Map();
		return r.current.length = 0, a && (a.current.length = 0), e.forEach((e) => {
			t.set(e.element, {
				...e.registration.metadata ?? {},
				index: e.index
			}), r.current[e.index] = e.element, a && (a.current[e.index] = e.registration.label === void 0 ? e.registration.textRef?.current?.textContent ?? e.element.textContent : e.registration.label);
		}), d.current = r.current.length, t;
	});
	function y(e) {
		if (m.current?.disconnect(), m.current = null, typeof MutationObserver != "function" || e.length < 2) return;
		let t = new MutationObserver((n) => {
			if (!tQ(n)) return;
			let r = null;
			for (let n of e) if (n.isConnected) {
				if (r && nQ(r, n) > 0) {
					t.disconnect(), h();
					return;
				}
				r = n;
			}
		});
		m.current = t;
		let n = /* @__PURE__ */ new Set();
		for (let t = 1; t < e.length; t += 1) {
			let r = eQ(e[t - 1], e[t]);
			r && n.add(r);
		}
		n.forEach((e) => t.observe(e, { childList: !0 }));
	}
	let b = L(() => {
		let [e, t] = $Z(u), n = v(e), r = p.current, i = !r || r.length !== e.length || e.some((e, t) => {
			let n = r[t];
			return e.index !== n.index || e.element !== n.element || e.registration.index !== n.registration.index || e.registration.metadata !== n.registration.metadata;
		});
		y(t), p.current = e, f.current = !1, i && (l.forEach((e) => e(n)), s(n));
	});
	I(() => (!f.current && p.current && v(p.current), () => {
		r.current = [], a && (a.current = []);
	}), [
		r,
		a,
		v
	]), I(() => {
		f.current && b();
	}), I(() => () => {
		m.current?.disconnect(), f.current = !0;
	}, []);
	let x = L((e) => (l.add(e), () => {
		l.delete(e);
	})), S = i.useMemo(() => ({
		register: g,
		unregister: _,
		subscribeMapChange: x,
		nextIndexRef: d
	}), [
		g,
		_,
		x,
		d
	]);
	return /*#__PURE__*/ n(PZ.Provider, {
		value: S,
		children: t
	});
}
function ZZ() {
	return /* @__PURE__ */ new Map();
}
function QZ() {
	return /* @__PURE__ */ new Set();
}
function $Z(e) {
	let t = /* @__PURE__ */ new Set(), n = [], r = [];
	e.forEach((e, i) => {
		if (!i.isConnected) return;
		let a = e.index, o = {
			index: a ?? -1,
			element: i,
			registration: e
		};
		a === null ? r.push(o) : a >= 0 && (t.add(a), n.push(o));
	});
	let i = 0;
	return r.sort((e, t) => nQ(e.element, t.element)), r.forEach((e) => {
		for (; t.has(i);) i += 1;
		e.index = i, n.push(e), i += 1;
	}), t.size > 0 && n.sort((e, t) => e.index - t.index), [n, r.map((e) => e.element)];
}
function eQ(e, t) {
	let n = e.parentElement;
	for (; n && !n.contains(t);) n = n.parentElement;
	return n;
}
function tQ(e) {
	for (let t of e) for (let e = 0; e < t.removedNodes.length; e += 1) if (t.removedNodes[e].isConnected) return !0;
	return !1;
}
function nQ(e, t) {
	return e.nextElementSibling === t ? -1 : t.nextElementSibling === e ? 1 : e.compareDocumentPosition(t) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
}
// ../../node_modules/.pnpm/@base-ui+utils@0.5.0_@types+react@19.3.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/utils/useEnhancedClickHandler.mjs
function rQ(e) {
	let t = i.useRef(""), n = i.useCallback((n) => {
		n.defaultPrevented || (t.current = n.pointerType, e(n, n.pointerType));
	}, [e]);
	return {
		onClick: i.useCallback((n) => {
			n.detail === 0 ? e(n, "keyboard") : ("pointerType" in n ? e(n, n.pointerType) : e(n, t.current), t.current = "");
		}, [e]),
		onPointerDown: n
	};
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/internals/useValueChanged.mjs
function iQ(e, t) {
	let n = i.useRef(e), r = L(t);
	I(() => {
		n.current !== e && r(n.current), n.current = e;
	}, [e, r]);
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/utils/useOpenInteractionType.mjs
function aQ(e, t) {
	let { onClick: n, onPointerDown: r } = rQ(L((n, r) => {
		(typeof e == "function" ? e() : e) || t(r || (Jl ? "touch" : ""));
	}));
	return i.useMemo(() => ({
		onClick: n,
		onPointerDown: r
	}), [n, r]);
}
function oQ(e) {
	let [t, n] = i.useState(null), r = aQ(e, n);
	return iQ(e, (t) => {
		t && !e && n(null);
	}), i.useMemo(() => ({
		openMethod: t,
		triggerProps: r
	}), [t, r]);
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/utils/getHighlightReason.mjs
function sQ(e) {
	return e == null ? Cd : e.type.startsWith("key") ? Ld : e.type.startsWith("mouse") || e.type.startsWith("pointer") ? Rd : Cd;
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/utils/getPseudoElementBounds.mjs
var cQ = 5;
function lQ(e, t) {
	let n = uQ(t);
	return e.clientX >= n.left - cQ && e.clientX <= n.right + cQ && e.clientY >= n.top - cQ && e.clientY <= n.bottom + cQ;
}
function uQ(e) {
	let t = e.getBoundingClientRect(), n = lu(e);
	if (eu) return t;
	let r = n.getComputedStyle(e, "::before"), i = n.getComputedStyle(e, "::after");
	if (r.content === "none" && i.content === "none") return t;
	let a = parseFloat(r.width) || 0, o = parseFloat(r.height) || 0, s = parseFloat(i.width) || 0, c = parseFloat(i.height) || 0, l = Math.max(t.width, a, s), u = Math.max(t.height, o, c), d = l - t.width, f = u - t.height;
	return {
		left: t.left - d / 2,
		right: t.right + d / 2,
		top: t.top - f / 2,
		bottom: t.bottom + f / 2
	};
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/internals/composite/item/useCompositeItem.mjs
function dQ(e = {}) {
	let { highlightItemOnHover: t, highlightedIndex: n, onHighlightedIndexChange: r } = OZ(), { ref: a, index: o } = IZ(e), s = n === o, c = i.useRef(null), l = qd(a, c);
	return {
		compositeProps: {
			tabIndex: s ? 0 : -1,
			onFocus() {
				r(o);
			},
			onMouseMove() {
				let e = c.current;
				if (!t || !e) return;
				let n = e.hasAttribute("disabled") || e.ariaDisabled === "true";
				!s && !n && e.focus();
			}
		},
		compositeRef: l,
		index: o
	};
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/internals/composite/item/CompositeItem.mjs
function fQ(e) {
	let { render: t, className: n, style: r, state: i = Nl, props: a = Ml, refs: o = Ml, metadata: s, stateAttributesMapping: c, tag: l = "div", ...u } = e, { compositeProps: d, compositeRef: f } = dQ({ metadata: s });
	return Op(l, e, {
		state: i,
		ref: [f, ...o],
		props: [
			d,
			...a,
			u
		],
		stateAttributesMapping: c
	});
}
// ../../node_modules/.pnpm/@base-ui+utils@0.5.0_@types+react@19.3.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/utils/isElementDisabled.mjs
function pQ(e) {
	return e == null || e.hasAttribute("disabled") || e.getAttribute("aria-disabled") === "true";
}
// ../../node_modules/.pnpm/@base-ui+utils@0.5.0_@types+react@19.3.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/utils/stringifyLocale.mjs
function mQ(e) {
	return Array.isArray(e) ? e.map((e) => mQ(e)).join(",") : e == null ? "" : String(e);
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/internals/serializeValue.mjs
function hQ(e) {
	if (e == null) return "";
	if (typeof e == "string") return e;
	try {
		return JSON.stringify(e);
	} catch {
		return String(e);
	}
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/internals/resolveValueLabel.mjs
function gQ(e) {
	return typeof e == "object" && !!e && Array.isArray(e.items);
}
function _Q(e) {
	return gQ(e?.[0]);
}
function vQ(e) {
	return _Q(e) ? e.flatMap((e) => e.items) : e;
}
function yQ(e) {
	if (!Array.isArray(e)) return e != null && "null" in e;
	let t = e;
	if (_Q(t)) {
		for (let e of t) for (let t of e.items) if (t && t.value == null && t.label != null) return !0;
		return !1;
	}
	for (let e of t) if (e && e.value == null && e.label != null) return !0;
	return !1;
}
function bQ(e, t) {
	if (t && e != null) return t(e) ?? "";
	if (e && typeof e == "object") {
		if ("label" in e && e.label != null) return String(e.label);
		if ("value" in e) return String(e.value);
	}
	return hQ(e);
}
function xQ(e, t) {
	return t && e != null ? t(e) ?? "" : e && typeof e == "object" && "value" in e && "label" in e ? hQ(e.value) : hQ(e);
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/internals/filter.mjs
var SQ = /* @__PURE__ */ new Map();
function CQ(e = {}) {
	let { locale: t, ...n } = e, r = {
		usage: "search",
		sensitivity: "base",
		ignorePunctuation: !0,
		...n
	}, i = `${mQ(t)}|${JSON.stringify(r)}`, a = SQ.get(i);
	if (a) return a;
	let o = new Intl.Collator(t, r), s = {
		contains(e, t, n) {
			if (!t) return !0;
			let r = bQ(e, n);
			for (let e = 0; e <= r.length - t.length; e += 1) if (o.compare(r.slice(e, e + t.length), t) === 0) return !0;
			return !1;
		},
		startsWith(e, t, n) {
			if (!t) return !0;
			let r = bQ(e, n);
			return o.compare(r.slice(0, t.length), t) === 0;
		},
		endsWith(e, t, n) {
			if (!t) return !0;
			let r = bQ(e, n), i = t.length;
			return r.length >= i && o.compare(r.slice(r.length - i), t) === 0;
		}
	};
	return SQ.set(i, s), s;
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/internals/useInitialLiveRegionTextMutation.mjs
var wQ = "⁠";
function TQ(e) {
	let t = e.ownerDocument.createTreeWalker(e, NodeFilter.SHOW_TEXT), n = null;
	for (; t.nextNode();) {
		let e = t.currentNode;
		e.nodeValue !== "" && (n = e);
	}
	return n;
}
function EQ(e = !0) {
	let t = Vl(), n = i.useRef(null);
	return i.useEffect(() => {
		if (!e || Jl) return;
		let r = n.current;
		if (r == null) return;
		let i = TQ(r);
		if (i == null) return;
		let a = i.data, o = `${a}${wQ}`;
		return i.nodeValue = o, t.start(200, () => {
			i.nodeValue === o && (i.nodeValue = a);
		}), () => {
			t.clear(), i.nodeValue === o && (i.nodeValue = a);
		};
	}, [
		e,
		n,
		t
	]), n;
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/use-render/useRender.mjs
function DQ(e) {
	return Op(e.defaultTagName ?? "div", e, e);
}
// ../../apps/web/src/components/ui/button.tsx
var OQ = Dq("[--control-icon-color:currentColor] [&_svg]:-mx-0.5 relative inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-[var(--control-radius)] border font-medium text-base outline-none transition-[box-shadow,scale] [&:not([aria-haspopup]):not(:disabled):not([aria-disabled=true])]:will-change-[scale] [&:active:not([aria-haspopup])]:scale-[0.97] before:pointer-events-none before:absolute before:inset-0 before:rounded-[calc(var(--control-radius)-1px)] pointer-coarse:after:absolute pointer-coarse:after:size-full pointer-coarse:after:min-h-11 pointer-coarse:after:min-w-11 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-64 aria-disabled:cursor-not-allowed aria-disabled:opacity-64 sm:text-sm [&_svg:not([class*='text-'])]:text-[var(--control-icon-color)] [&_svg:not([class*='size-'])]:size-4.5 sm:[&_svg:not([class*='size-'])]:size-4 [&_svg]:pointer-events-none [&_svg]:shrink-0", {
	defaultVariants: {
		size: "default",
		variant: "default"
	},
	variants: {
		size: {
			compact: "h-7 gap-1 rounded-md px-[calc(--spacing(2)-1px)] text-xs before:rounded-[calc(var(--radius-md)-1px)] [&_svg:not([class*='size-'])]:size-3.5",
			default: "h-9 px-[calc(--spacing(3)-1px)] sm:h-8",
			icon: "size-9 sm:size-8",
			"icon-lg": "size-10 sm:size-9",
			"icon-micro": "size-5 rounded-sm p-0 before:rounded-[calc(var(--radius-sm)-1px)] [&_svg:not([class*='size-'])]:size-3",
			"icon-tiny": "size-4 p-0 [&_svg:not([class*='size-'])]:size-3",
			"icon-sm": "size-8 sm:size-7",
			"icon-sm-pill": "size-8 rounded-full before:rounded-full sm:size-7",
			"icon-xl": "size-11 sm:size-10 [&_svg:not([class*='size-'])]:size-5 sm:[&_svg:not([class*='size-'])]:size-4.5",
			"icon-xs": "size-7 sm:size-6 not-in-data-[slot=input-group]:[&_svg:not([class*='size-'])]:size-4 sm:not-in-data-[slot=input-group]:[&_svg:not([class*='size-'])]:size-3.5",
			lg: "h-10 px-[calc(--spacing(3.5)-1px)] sm:h-9",
			micro: "h-5 gap-1 rounded-sm px-[calc(--spacing(1.5)-1px)] text-[11px] before:rounded-[calc(var(--radius-sm)-1px)] sm:text-[11px] [&_svg:not([class*='size-'])]:size-3 sm:[&_svg:not([class*='size-'])]:size-3",
			multiline: "min-h-9 px-[calc(--spacing(3)-1px)] py-[calc(--spacing(1.5)-1px)] whitespace-normal sm:min-h-8",
			sm: "h-8 gap-1.5 px-[calc(--spacing(2.5)-1px)] sm:h-7",
			"sm-pill": "h-8 gap-1.5 rounded-full px-2.5 sm:h-7",
			"sm-multiline": "min-h-8 gap-1.5 px-[calc(--spacing(2.5)-1px)] py-[calc(--spacing(1)-1px)] whitespace-normal sm:min-h-7",
			xl: "h-11 px-[calc(--spacing(4)-1px)] text-lg sm:h-10 sm:text-base [&_svg:not([class*='size-'])]:size-5 sm:[&_svg:not([class*='size-'])]:size-4.5",
			xs: "h-7 gap-1 px-[calc(--spacing(2)-1px)] text-sm sm:h-6 sm:text-xs [&_svg:not([class*='size-'])]:size-4 sm:[&_svg:not([class*='size-'])]:size-3.5"
		},
		variant: {
			default: "not-disabled:inset-shadow-[0_1px_--theme(--color-white/16%)] border-primary bg-primary text-primary-foreground shadow-primary/24 shadow-xs [:active,[data-pressed]]:inset-shadow-[0_1px_--theme(--color-black/8%)] [:disabled,:active,[data-pressed]]:shadow-none [:hover,[data-pressed]]:bg-primary/90",
			destructive: "not-disabled:inset-shadow-[0_1px_--theme(--color-white/16%)] border-destructive bg-destructive text-white shadow-destructive/24 shadow-xs [:active,[data-pressed]]:inset-shadow-[0_1px_--theme(--color-black/8%)] [:disabled,:active,[data-pressed]]:shadow-none [:hover,[data-pressed]]:bg-destructive/90",
			"destructive-outline": "border-input bg-popover not-dark:bg-clip-padding text-destructive-foreground shadow-xs/5 not-disabled:not-active:not-data-pressed:before:shadow-[0_1px_--theme(--color-black/4%)] dark:bg-input/32 dark:not-disabled:before:shadow-[0_-1px_--theme(--color-white/2%)] dark:not-disabled:not-active:not-data-pressed:before:shadow-[0_-1px_--theme(--color-white/6%)] [:disabled,:active,[data-pressed]]:shadow-none [:hover,[data-pressed]]:border-destructive/32 [:hover,[data-pressed]]:bg-destructive/4",
			ghost: "[--control-icon-color:var(--contrast-muted-foreground)] border-transparent text-foreground data-pressed:bg-accent [:hover,[data-pressed]]:bg-accent",
			"ghost-muted": "[--control-icon-color:currentColor] border-transparent text-muted-foreground data-pressed:bg-accent [:hover,[data-pressed]]:bg-accent [:hover,[data-pressed]]:text-foreground",
			"ghost-destructive": "[--control-icon-color:currentColor] border-transparent text-muted-foreground data-pressed:bg-accent [:hover,[data-pressed]]:bg-accent [:hover,[data-pressed]]:text-destructive",
			glass: "surface-glass [--control-icon-color:var(--contrast-muted-foreground)] rounded-full border-border/60 text-foreground shadow-sm before:rounded-full [:hover,[data-pressed]]:border-border",
			link: "border-transparent underline-offset-4 [:hover,[data-pressed]]:underline",
			"media-close": "[--control-icon-color:currentColor] border-transparent bg-black/65 text-white shadow-sm ring-1 ring-white/20 [:hover,[data-pressed]]:bg-black/80 focus-visible:ring-white",
			"media-navigation": "[--control-icon-color:currentColor] absolute top-1/2 z-20 -translate-y-1/2 border-transparent text-white/90 [:hover,[data-pressed]]:bg-white/10 [:hover,[data-pressed]]:text-white focus-visible:ring-white focus-visible:ring-offset-transparent",
			outline: "[--control-icon-color:var(--contrast-muted-foreground)] border-input bg-popover not-dark:bg-clip-padding text-foreground shadow-xs/5 not-disabled:not-active:not-data-pressed:before:shadow-[0_1px_--theme(--color-black/4%)] dark:bg-input/32 dark:not-disabled:before:shadow-[0_-1px_--theme(--color-white/2%)] dark:not-disabled:not-active:not-data-pressed:before:shadow-[0_-1px_--theme(--color-white/6%)] [:disabled,:active,[data-pressed]]:shadow-none [:hover,[data-pressed]]:bg-accent/50 dark:[:hover,[data-pressed]]:bg-input/64",
			overlay: "border-transparent bg-black/70 text-white/65 [:hover,[data-pressed]]:bg-black/90",
			secondary: "border-transparent bg-secondary text-secondary-foreground [:active,[data-pressed]]:bg-secondary/80 [:hover,[data-pressed]]:bg-secondary/90",
			"warning-outline": "border-warning/32 bg-warning-surface text-warning-foreground shadow-xs/5 [:disabled,:active,[data-pressed]]:shadow-none [:hover,[data-pressed]]:border-warning/40 [:hover,[data-pressed]]:bg-warning/16 dark:[:hover,[data-pressed]]:bg-warning/24"
		}
	}
});
function kQ(t) {
	let n = e(9), r, i, a, o;
	if (n[0] !== t) {
		let { className: e, variant: s, size: c, render: l, ...u } = t;
		r = l;
		let d = r ? void 0 : "button", f = {
			className: D$(OQ({
				className: e,
				size: c,
				variant: s
			})),
			"data-slot": "button",
			type: d
		};
		o = DQ, i = "button", a = hp(f, u), n[0] = t, n[1] = r, n[2] = i, n[3] = a, n[4] = o;
	} else r = n[1], i = n[2], a = n[3], o = n[4];
	let s;
	return n[5] !== r || n[6] !== i || n[7] !== a ? (s = {
		defaultTagName: i,
		props: a,
		render: r
	}, n[5] = r, n[6] = i, n[7] = a, n[8] = s) : s = n[8], o(s);
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/field/control/FieldControlDataAttributes.mjs
var AQ = "data-valid", jQ = "data-invalid", MQ = {
	badInput: !1,
	customError: !1,
	patternMismatch: !1,
	rangeOverflow: !1,
	rangeUnderflow: !1,
	stepMismatch: !1,
	tooLong: !1,
	tooShort: !1,
	typeMismatch: !1,
	valid: null,
	valueMissing: !1
}, NQ = {
	valid: null,
	touched: !1,
	dirty: !1,
	filled: !1,
	focused: !1
}, PQ = {
	disabled: !1,
	...NQ
}, FQ = { valid(e) {
	return e === null ? null : e ? { [AQ]: "" } : { [jQ]: "" };
} }, IQ = {
	invalid: void 0,
	name: void 0,
	validityData: {
		state: MQ,
		errors: [],
		error: "",
		value: "",
		initialValue: null
	},
	setValidityData: jl,
	disabled: void 0,
	setTouched: jl,
	setDirty: jl,
	setFilled: jl,
	setFocused: jl,
	focusOwnerRef: { current: void 0 },
	validationMode: "onSubmit",
	shouldValidateOnChange: () => !1,
	state: PQ,
	registerFieldControl: jl,
	validation: {
		getValidationProps: (e, t = Nl) => t,
		inputRef: { current: null },
		registeredInputs: /* @__PURE__ */ new Map(),
		registerInput: jl,
		getInputControl: () => null,
		commit: async () => {},
		change: jl
	}
}, LQ = /*#__PURE__*/ i.createContext(IQ);
function RQ(e = !0) {
	let t = i.useContext(LQ);
	if (t.setValidityData === jl && !e) throw Error(Fl(28));
	return t;
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/internals/form-context/FormContext.mjs
var zQ = /*#__PURE__*/ i.createContext({
	elementRef: { current: null },
	formRef: { current: { fields: /* @__PURE__ */ new Map() } },
	errors: {},
	clearErrors: jl,
	validationMode: "onSubmit",
	submitCountRef: { current: 0 }
});
function BQ() {
	return i.useContext(zQ);
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/internals/labelable-provider/LabelableContext.mjs
var VQ = /*#__PURE__*/ i.createContext({
	controlId: void 0,
	registerControlId: jl,
	resetControlId: jl,
	labelId: void 0,
	setLabelId: jl,
	messageIds: [],
	setMessageIds: jl,
	getDescriptionProps: (e) => e
});
function HQ() {
	return i.useContext(VQ);
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/internals/labelable-provider/useLabelableId.mjs
function UQ(e = {}) {
	let { id: t, enabled: n = !0 } = e, { controlId: r, registerControlId: a, resetControlId: o } = HQ(), s = xg(), c = Cl(() => Symbol()), l = i.useRef(!1), u = i.useRef(!1), d = L(() => {
		l.current && a !== jl && (l.current = !1, a(c.current, void 0));
	});
	return I(() => {
		if (!n || a === jl) {
			d();
			return;
		}
		let e;
		if (t !== void 0) u.current = !0, e = t;
		else if (u.current) e = s;
		else {
			o();
			return;
		}
		e === void 0 ? d() : (l.current = !0, a(c.current, e));
	}, [
		t,
		n,
		a,
		o,
		s,
		c,
		d
	]), I(() => d, [d]), (n ? r : void 0) ?? t ?? s;
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/internals/field-root-context/useSetFieldFocused.mjs
function WQ(e, t, n) {
	let { setFocused: r, focusOwnerRef: i } = RQ(), a = L((t) => {
		(t ? !e : i.current === a) && (i.current = t && a, n?.(t), r(t));
	});
	return I(() => {
		let e = t.current;
		return e?.getRootNode()?.activeElement === e && a(!0), () => a(!1);
	}, [
		e,
		t,
		a
	]), a;
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/internals/field-register-control/useRegisterFieldControl.mjs
function GQ(e, t, n, r, i = !0, a) {
	let { registerFieldControl: o } = RQ(), s = Cl(() => Symbol());
	I(() => {
		let c = s.current;
		i ? o(c, {
			controlRef: e,
			getValue: r,
			id: t,
			name: a,
			value: n
		}) : o(c, void 0);
	}, [
		e,
		i,
		r,
		t,
		a,
		o,
		s,
		n
	]), I(() => {
		let e = s.current;
		return () => {
			o(e, void 0);
		};
	}, [o, s]);
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/field/control/FieldControl.mjs
var KQ = /*#__PURE__*/ i.forwardRef(function(e, t) {
	let { render: n, className: r, id: a, name: o, value: s, disabled: c = !1, onValueChange: l, defaultValue: u, autoFocus: d = !1, style: f, ...p } = e, { state: m, name: h, disabled: g, setTouched: _, setDirty: v, validityData: y, setFilled: b, validationMode: x, validation: S } = RQ(), { clearErrors: C, elementRef: w, submitCountRef: T } = BQ(), E = g || c, D = h ?? o, O = {
		...m,
		disabled: E
	}, { labelId: k } = HQ(), ee = UQ({ id: a }), A = s !== void 0, j = s == null ? void 0 : String(s), M = L(() => S.inputRef.current?.value);
	GQ(S.inputRef, ee, j, M, !E, o), I(() => {
		let e = j ?? S.inputRef.current?.value;
		e !== void 0 && b(e !== "");
	}, [
		j,
		u,
		S.inputRef,
		b
	]), iQ(j, () => {
		j !== void 0 && (C(D), v(j !== (y.initialValue ?? "")), S.change(j));
	});
	let te = i.useRef(null), N = WQ(E, te), P = Vl();
	return Op("input", e, {
		ref: [t, te],
		state: O,
		props: [
			{
				id: ee,
				disabled: E,
				name: D,
				ref: S.inputRef,
				"aria-labelledby": k,
				autoFocus: d,
				...A ? { value: s } : { defaultValue: u },
				onChange(e) {
					let t = e.currentTarget.value, n = xd(Cd, e.nativeEvent);
					l?.(t, n), !A && (v(t !== (y.initialValue ?? "")), b(t !== ""), !e.nativeEvent.defaultPrevented && !n.isCanceled && (C(D), S.change(t)));
				},
				onFocus() {
					N(!0);
				},
				onBlur(e) {
					if (_(!0), N(!1), x === "onBlur") {
						let t = e.currentTarget.value;
						S.commit(t), A && queueMicrotask(() => {
							let e = S.inputRef.current?.value;
							e !== void 0 && e !== t && e !== (y.initialValue ?? "") && S.commit(e);
						});
					}
				},
				onKeyDown(e) {
					if (e.currentTarget.tagName === "INPUT" && e.key === "Enter") {
						_(!0);
						let t = e.currentTarget.value, n = e.currentTarget.form;
						if (n && n === w.current && !e.defaultPrevented) {
							let t = e.currentTarget, n = T.current;
							P.start(0, () => {
								T.current === n && S.commit(t.value);
							});
						} else S.commit(t);
					}
				}
			},
			p,
			(e) => S.getValidationProps(E, e)
		],
		stateAttributesMapping: FQ
	});
}), qQ = /*#__PURE__*/ i.forwardRef(function(e, t) {
	return /*#__PURE__*/ n(KQ, {
		ref: t,
		...e
	});
});
// ../../apps/web/src/components/ui/input.tsx
function JQ(t) {
	let r = e(35), i, a, o, s, c, l;
	r[0] === t ? (i = r[1], a = r[2], o = r[3], s = r[4], c = r[5], l = r[6]) : ({className: i, size: o, font: s, unstyled: c, nativeInput: l, ...a} = t, r[0] = t, r[1] = i, r[2] = a, r[3] = o, r[4] = s, r[5] = c, r[6] = l);
	let u = o === void 0 ? "default" : o, d = s === void 0 ? "default" : s, f = c !== void 0 && c, p = l !== void 0 && l, m = u === "compact" && "h-7 px-[calc(--spacing(2.5)-1px)] text-xs leading-7 sm:h-7 sm:leading-7", h = u === "sm" && "h-7.5 px-[calc(--spacing(2.5)-1px)] leading-7.5 sm:h-6.5 sm:leading-6.5", g = u === "lg" && "h-9.5 leading-9.5 sm:h-8.5 sm:leading-8.5", _ = a.type === "search" && "[&::-webkit-search-cancel-button]:appearance-none [&::-webkit-search-decoration]:appearance-none [&::-webkit-search-results-button]:appearance-none [&::-webkit-search-results-decoration]:appearance-none", v = a.type === "number" && "[appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none", y = a.type === "file" && "text-muted-foreground file:me-3 file:bg-transparent file:font-medium file:text-foreground file:text-sm", b;
	r[7] !== y || r[8] !== m || r[9] !== h || r[10] !== g || r[11] !== _ || r[12] !== v ? (b = D$("h-8.5 w-full min-w-0 rounded-[inherit] px-[calc(--spacing(3)-1px)] leading-8.5 outline-none placeholder:text-placeholder sm:h-7.5 sm:leading-7.5 [transition:background-color_5000000s_ease-in-out_0s]", m, h, g, _, v, y), r[7] = y, r[8] = m, r[9] = h, r[10] = g, r[11] = _, r[12] = v, r[13] = b) : b = r[13];
	let x = b, S;
	if (p) {
		let e, t;
		if (r[14] !== a) {
			let { style: n, onValueChange: i, ...o } = a;
			t = n, e = o, r[14] = a, r[15] = e, r[16] = t;
		} else e = r[15], t = r[16];
		let i = typeof t == "function" ? void 0 : t, o = typeof u == "number" ? u : void 0, s = e, c;
		r[17] !== x || r[18] !== i || r[19] !== o || r[20] !== s ? (c = /* @__PURE__ */ n("input", {
			className: x,
			"data-slot": "input",
			size: o,
			style: i,
			...s
		}), r[17] = x, r[18] = i, r[19] = o, r[20] = s, r[21] = c) : c = r[21], S = c;
	} else {
		let e = typeof u == "number" ? u : void 0, t;
		r[22] !== x || r[23] !== a || r[24] !== e ? (t = /* @__PURE__ */ n(qQ, {
			className: x,
			"data-slot": "input",
			size: e,
			...a
		}), r[22] = x, r[23] = a, r[24] = e, r[25] = t) : t = r[25], S = t;
	}
	let C;
	r[26] !== i || r[27] !== d || r[28] !== u || r[29] !== f ? (C = D$(!f && "relative inline-flex w-full rounded-lg border border-input bg-background not-dark:bg-clip-padding text-base text-foreground shadow-xs/5 ring-ring/24 transition-shadow before:pointer-events-none before:absolute before:inset-0 before:rounded-[calc(var(--radius-lg)-1px)] not-has-disabled:not-has-focus-visible:not-has-aria-invalid:before:shadow-[0_1px_--theme(--color-black/4%)] has-focus-visible:has-aria-invalid:border-destructive/64 has-focus-visible:has-aria-invalid:ring-destructive/16 has-aria-invalid:border-destructive/36 has-focus-visible:border-ring has-autofill:bg-foreground/4 has-disabled:opacity-64 has-[:disabled,:focus-visible,[aria-invalid]]:shadow-none has-focus-visible:ring-[3px] has-focus-visible:ring-inset sm:text-sm dark:bg-input/32 dark:has-autofill:bg-foreground/8 dark:has-aria-invalid:ring-destructive/24 dark:not-has-disabled:not-has-focus-visible:not-has-aria-invalid:before:shadow-[0_-1px_--theme(--color-white/6%)]", !f && u === "compact" && "rounded-md before:rounded-[calc(var(--radius-md)-1px)]", d === "mono" && "font-mono tabular-nums", i) || void 0, r[26] = i, r[27] = d, r[28] = u, r[29] = f, r[30] = C) : C = r[30];
	let w;
	return r[31] !== S || r[32] !== u || r[33] !== C ? (w = /* @__PURE__ */ n("span", {
		className: C,
		"data-size": u,
		"data-slot": "input-control",
		children: S
	}), r[31] = S, r[32] = u, r[33] = C, r[34] = w) : w = r[34], w;
}
// ../../apps/web/src/components/ui/badge.tsx
var YQ = Dq("relative inline-flex shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-sm border border-transparent font-medium outline-none transition-shadow focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-64 [&_svg:not([class*='opacity-'])]:opacity-80 [&_svg:not([class*='size-'])]:size-3.5 sm:[&_svg:not([class*='size-'])]:size-3 [&_svg]:pointer-events-none [&_svg]:shrink-0 [button&,a&]:cursor-pointer [button&,a&]:pointer-coarse:after:absolute [button&,a&]:pointer-coarse:after:size-full [button&,a&]:pointer-coarse:after:min-h-11 [button&,a&]:pointer-coarse:after:min-w-11", {
	defaultVariants: {
		size: "default",
		variant: "default"
	},
	variants: {
		size: {
			control: "h-7 min-w-7 rounded-[var(--control-radius)] px-[calc(--spacing(2)-1px)] text-sm sm:h-6 sm:min-w-6 sm:text-xs",
			default: "h-5.5 min-w-5.5 px-[calc(--spacing(1)-1px)] text-sm sm:h-4.5 sm:min-w-4.5 sm:text-xs",
			lg: "h-6.5 min-w-6.5 px-[calc(--spacing(1.5)-1px)] text-base sm:h-5.5 sm:min-w-5.5 sm:text-sm",
			sm: "h-5 min-w-5 rounded-[.25rem] px-[calc(--spacing(1)-1px)] text-xs leading-none sm:h-4 sm:min-w-4 sm:text-[.625rem]"
		},
		variant: {
			default: "bg-primary text-primary-foreground [button&,a&]:hover:bg-primary/90",
			destructive: "bg-destructive text-white [button&,a&]:hover:bg-destructive/90",
			error: "bg-destructive/8 text-destructive-foreground dark:bg-destructive/16",
			info: "bg-info/8 text-info-foreground dark:bg-info/16",
			outline: "border-input bg-background text-foreground dark:bg-input/32 [button&,a&]:hover:bg-accent/50 dark:[button&,a&]:hover:bg-input/48",
			secondary: "bg-secondary text-secondary-foreground [button&,a&]:hover:bg-secondary/90",
			success: "bg-success/8 text-success-foreground dark:bg-success/16",
			warning: "bg-warning/8 text-warning-foreground dark:bg-warning/16",
			label: "bg-[color-mix(in_srgb,var(--label)_8%,transparent)] text-[color-mix(in_srgb,var(--label)_30%,var(--color-foreground))] dark:bg-[color-mix(in_srgb,var(--label)_12%,transparent)] dark:text-[color-mix(in_srgb,var(--label)_45%,var(--color-foreground))]"
		}
	}
});
function XQ(t) {
	let n = e(9), r, i, a, o;
	if (n[0] !== t) {
		let { className: e, variant: s, size: c, render: l, ...u } = t;
		r = l;
		let d = {
			className: D$(YQ({
				className: e,
				size: c,
				variant: s
			})),
			"data-slot": "badge"
		};
		o = DQ, i = "span", a = hp(d, u), n[0] = t, n[1] = r, n[2] = i, n[3] = a, n[4] = o;
	} else r = n[1], i = n[2], a = n[3], o = n[4];
	let s;
	return n[5] !== r || n[6] !== i || n[7] !== a ? (s = {
		defaultTagName: i,
		props: a,
		render: r
	}, n[5] = r, n[6] = i, n[7] = a, n[8] = s) : s = n[8], o(s);
}
// ../../node_modules/.pnpm/@base-ui+utils@0.5.0_@types+react@19.3.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/utils/useOnFirstRender.mjs
function ZQ(e) {
	let t = i.useRef(!0);
	t.current && (t.current = !1, e());
}
// ../../node_modules/.pnpm/@base-ui+utils@0.5.0_@types+react@19.3.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/utils/areArraysEqual.mjs
function QQ(e, t, n = Object.is) {
	let { length: r } = e;
	if (r !== t.length) return !1;
	for (let i = 0; i < r; i += 1) if (!n(e[i], t[i])) return !1;
	return !0;
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/internals/itemEquality.mjs
var $Q = (e, t) => Object.is(e, t);
function e$(e, t, n) {
	return e == null || t == null ? Object.is(e, t) : n(e, t);
}
function t$(e, t, n) {
	return Array.isArray(e) && Array.isArray(t) ? !QQ(e, t, (e, t) => e$(e, t, n)) : e !== t;
}
function n$(e, t, n) {
	return e ? e.some((e) => e !== void 0 && e$(t, e, n)) : !1;
}
function r$(e, t, n) {
	return e ? e.findIndex((e) => e !== void 0 && e$(e, t, n)) : -1;
}
function i$(e, t) {
	if (t !== $Q) return (n) => n$(e, n, t);
	let n = new Set(e);
	return n.delete(void 0), (t) => n.has(t) && (t !== 0 || e.some((e) => Object.is(t, e)));
}
function a$(e, t, n, r) {
	let i = r && Array.isArray(t) ? e.findIndex(i$(t, n)) : r$(e, t, n);
	return i === -1 ? null : i;
}
function o$(e, t, n, r, i, a) {
	return n$(r, t, i) ? a != null && e > a && n$(r, n[a], i) ? a : e : e === a ? a$(n, r, i, !0) : a;
}
function s$(e, t, n) {
	return e.filter((e) => !e$(t, e, n));
}
// ../../node_modules/.pnpm/@base-ui+utils@0.5.0_@types+react@19.3.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/utils/clamp.mjs
function c$(e, t = -(2 ** 53 - 1), n = 2 ** 53 - 1) {
	return Math.max(t, Math.min(e, n));
}
function l$(e, t) {
	if (t <= 0) return 0;
	let n = c$(e, 0, t), r = n, i = t - n, a = r <= 1, o = i <= 1;
	return a && o ? r <= i ? 0 : t : a ? 0 : o ? t : n;
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/utils/resolveAriaLabelledBy.mjs
function u$(e, t) {
	return e ?? t;
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/utils/styles.mjs
var d$ = "base-ui-disable-scrollbar", f$ = {
	className: d$,
	getElement(e) {
		return /*#__PURE__*/ n("style", {
			nonce: e,
			href: d$,
			precedence: "base-ui:low",
			children: `.${d$}{scrollbar-width:none}.${d$}::-webkit-scrollbar{display:none}`
		});
	}
}, p$ = /*#__PURE__*/ i.createContext(void 0), m$ = { disableStyleElements: !1 };
function h$() {
	return i.useContext(p$) ?? m$;
}
// ../client-runtime/src/state/providerInstanceDisplay.ts
function g$(e) {
	return e.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ").trim().replace(/\b\w/g, (e) => e.toUpperCase());
}
function _$(e) {
	let t = ZX(e.instanceId, e.driver);
	if (t) return t;
	let n = e.displayName?.trim(), r = nR[e.driver] ?? g$(e.driver);
	if (n && n !== r) return n;
	if (e.instanceId !== PL(e.driver)) {
		let t = g$(e.instanceId);
		if (t.length > 0) return t;
	}
	return n || r;
}
function v$(e) {
	let t = (e) => e.split(/\s+/u).map((e) => e.replace(/^['’]+|['’]+$/gu, "")).filter(Boolean), n = t(e.replace(/[^\P{P}'’]+/gu, " "));
	return n.length === 1 && (n = t(n[0].replace(/(\p{Ll})(\p{Lu})/gu, "$1 $2"))), n.length === 0 ? "" : n.length === 1 ? Array.from(n[0]).slice(0, 2).join("").toUpperCase() : n.slice(0, 2).map((e) => Array.from(e)[0]?.toUpperCase() ?? "").join("");
}
function y$(e) {
	let t = e?.trim();
	if (t) return /^#[0-9a-fA-F]{6}$/u.test(t) ? t : void 0;
}
function b$(e) {
	let t = (t) => {
		let n = Number.parseInt(e.slice(t, t + 2), 16) / 255;
		return n <= .04045 ? n / 12.92 : ((n + .055) / 1.055) ** 2.4;
	}, n = .2126 * t(1) + .7152 * t(3) + .0722 * t(5);
	return (n + .05) / .05 >= 1.05 / (n + .05) ? "#000000" : "#ffffff";
}
function x$(e) {
	return e.instanceId !== void 0 && ZX(e.instanceId, e.driverKind) !== void 0;
}
function S$(e, t) {
	if (y$(e.accentColor)) return !0;
	if (x$(e)) return !1;
	let n = e.showInPicker === !1, r = 0;
	for (let i of t) if (i.driverKind === e.driverKind && !x$(i) && i.showInPicker === !1 === n && (!e.enabled || i.enabled) && (e.driverKind !== "acpRegistry" || i.acpRegistryAgentId === e.acpRegistryAgentId) && ++r > 1) return !0;
	return !1;
}
kL.make("t3code_no_provider");
function C$(e) {
	if (!e.enabled || !e.isAvailable) return !1;
	if (e.status === "ready") return !0;
	if (e.status !== "warning") return !1;
	let t = new Set(e.snapshot.subProviders?.flatMap((e) => e.unavailableReason === void 0 ? [e.name] : []));
	return e.models.some((e) => e.subProvider !== void 0 && t.has(e.subProvider));
}
function w$(e) {
	if (C$(e)) return !0;
	let { subProviders: t, auth: n, modelsRetained: r } = e.snapshot;
	return !e.enabled || !e.isAvailable || t !== void 0 ? !1 : r === !0 || e.status === "warning" && e.installed && n.status === "authenticated" && e.models.length > 0;
}
function T$(e) {
	return e.map((e) => {
		let t = e.instanceId, n = e.driver, r = t === PL(n);
		return {
			instanceId: t,
			driverKind: n,
			displayName: _$(e),
			accentColor: y$(e.accentColor),
			...n === "acpRegistry" && e.iconUrl ? { acpRegistryIconUrl: e.iconUrl } : {},
			continuationGroupKey: e.continuation?.groupKey,
			enabled: e.enabled,
			installed: e.installed,
			status: e.status,
			isDefault: r,
			isAvailable: e.availability !== "unavailable",
			snapshot: e,
			models: ZX(t, n) ? $X(e.models) : e.models
		};
	});
}
// ../../apps/web/src/lib/utils.ts
var E$ = aY({ extend: {
	theme: { text: [
		"2xs",
		"3xs",
		"4xs",
		"5xs"
	] },
	classGroups: { "bg-image": [{ bg: ["composer-seam-below", "composer-seam-above"] }] }
} });
function D$(...e) {
	return E$(Eq(e));
}
// ../../apps/web/src/env.ts
var O$ = typeof window < "u" && window.desktopBridge !== void 0, k$ = 52;
function A$() {
	return typeof navigator > "u" ? null : navigator.windowControlsOverlay ?? null;
}
function j$(e) {
	let t = A$();
	return t?.addEventListener("geometrychange", e), () => t?.removeEventListener("geometrychange", e);
}
function M$() {
	if (O$ && Sq(navigator.platform)) return k$;
	let e = A$();
	return e?.visible ? e.getTitlebarAreaRect().bottom : 0;
}
function N$() {
	return w(j$, M$, P$);
}
function P$() {
	return 0;
}
// ../../apps/web/src/components/ui/tooltip.tsx
var F$ = 5, I$ = l(null), L$ = l(null);
function R$(t) {
	let r = e(17), i = m(L$), a = S(null), o = t.actionsRef ?? a, s, c;
	if (r[0] !== o || r[1] !== i ? (s = () => () => i?.release(o), c = [o, i], r[0] = o, r[1] = i, r[2] = s, r[3] = c) : (s = r[2], c = r[3]), v(s, c), !i) {
		let e;
		return r[4] === t ? e = r[5] : (e = /* @__PURE__ */ n(yg, { ...t }), r[4] = t, r[5] = e), e;
	}
	let l;
	r[6] !== o || r[7] !== t || r[8] !== i ? (l = (e, n) => {
		t.onOpenChange?.(e, n), !e && !n.isCanceled && i.release(o);
	}, r[6] = o, r[7] = t, r[8] = i, r[9] = l) : l = r[9];
	let u;
	r[10] !== o || r[11] !== t || r[12] !== l ? (u = /* @__PURE__ */ n(yg, {
		...t,
		actionsRef: o,
		onOpenChange: l
	}), r[10] = o, r[11] = t, r[12] = l, r[13] = u) : u = r[13];
	let d;
	return r[14] !== o || r[15] !== u ? (d = /* @__PURE__ */ n(I$, {
		value: o,
		children: u
	}), r[14] = o, r[15] = u, r[16] = d) : d = r[16], d;
}
function z$(t) {
	let r = e(9), i = m(L$), a = m(I$);
	if (!i || !a) {
		let e;
		return r[0] === t ? e = r[1] : (e = /* @__PURE__ */ n(Eg, {
			"data-slot": "tooltip-trigger",
			...t
		}), r[0] = t, r[1] = e), e;
	}
	let o;
	r[2] !== a || r[3] !== t || r[4] !== i ? (o = (e) => {
		t.onMouseEnter?.(e), i.hover(e.currentTarget, a, () => a.current?.close());
	}, r[2] = a, r[3] = t, r[4] = i, r[5] = o) : o = r[5];
	let s;
	return r[6] !== t || r[7] !== o ? (s = /* @__PURE__ */ n(Eg, {
		"data-slot": "tooltip-trigger",
		...t,
		onMouseEnter: o
	}), r[6] = t, r[7] = o, r[8] = s) : s = r[8], s;
}
function B$(t) {
	let r = e(5), i = F$ + N$(), a;
	r[0] === i ? a = r[1] : (a = {
		top: i,
		right: F$,
		bottom: F$,
		left: F$
	}, r[0] = i, r[1] = a);
	let o;
	return r[2] !== t || r[3] !== a ? (o = /* @__PURE__ */ n(e_, {
		className: "pointer-events-none z-[140] max-w-(--available-width) transition-[top,left,right,bottom,transform] data-instant:transition-none",
		collisionPadding: a,
		"data-slot": "tooltip-positioner",
		...t
	}), r[2] = t, r[3] = a, r[4] = o) : o = r[4], o;
}
function V$(t) {
	let r = e(25), i, a, o, s, c, l, u, d;
	r[0] === t ? (i = r[1], a = r[2], o = r[3], s = r[4], c = r[5], l = r[6], u = r[7], d = r[8]) : ({className: o, align: c, sideOffset: l, side: u, variant: d, anchor: i, children: a, ...s} = t, r[0] = t, r[1] = i, r[2] = a, r[3] = o, r[4] = s, r[5] = c, r[6] = l, r[7] = u, r[8] = d);
	let f = c === void 0 ? "center" : c, p = l === void 0 ? 4 : l, m = u === void 0 ? "top" : u, h = d === void 0 ? "default" : d, g = h === "glass" ? "dropdown-glass shadow-xl shadow-black/25 before:hidden" : "border bg-popover not-dark:bg-clip-padding shadow-md/5", _ = h === "code" ? "max-w-120 wrap-anywhere text-left font-mono text-[11px] leading-relaxed" : "max-w-80 wrap-anywhere whitespace-normal leading-snug", v;
	r[9] !== o || r[10] !== g || r[11] !== _ ? (v = D$("relative flex origin-(--transform-origin) rounded-md text-popover-foreground text-xs transition-[scale,opacity] before:pointer-events-none before:absolute before:inset-0 before:rounded-[calc(var(--radius-md)-1px)] before:shadow-[0_1px_--theme(--color-black/4%)] data-ending-style:scale-98 data-starting-style:scale-98 data-ending-style:opacity-0 data-starting-style:opacity-0 data-instant:duration-0 dark:before:shadow-[0_-1px_--theme(--color-white/6%)]", g, _, o), r[9] = o, r[10] = g, r[11] = _, r[12] = v) : v = r[12];
	let y;
	r[13] === a ? y = r[14] : (y = /* @__PURE__ */ n("div", {
		className: "min-w-0 px-2 py-1",
		"data-slot": "tooltip-viewport",
		children: a
	}), r[13] = a, r[14] = y);
	let b;
	r[15] !== s || r[16] !== v || r[17] !== y ? (b = /* @__PURE__ */ n(t_, {
		className: v,
		"data-slot": "tooltip-popup",
		...s,
		children: y
	}), r[15] = s, r[16] = v, r[17] = y, r[18] = b) : b = r[18];
	let x;
	return r[19] !== f || r[20] !== i || r[21] !== m || r[22] !== p || r[23] !== b ? (x = /* @__PURE__ */ n(Ag, { children: /* @__PURE__ */ n(B$, {
		align: f,
		anchor: i,
		side: m,
		sideOffset: p,
		children: b
	}) }), r[19] = f, r[20] = i, r[21] = m, r[22] = p, r[23] = b, r[24] = x) : x = r[24], x;
}
// ../../apps/web/src/components/chat/ComposerEffortColumnView.tsx
var H$ = "flex h-8 w-full shrink-0 cursor-pointer items-center gap-2 rounded-sm px-2 text-left text-sm text-foreground outline-none hover:bg-foreground/[0.09] focus-visible:bg-foreground/[0.09] disabled:cursor-not-allowed disabled:opacity-64";
function U$(i) {
	let a = e(28), o = Ns(), s = i.tabStop ? 0 : -1, c;
	a[0] !== i.disabled || a[1] !== i.label || a[2] !== i.onPick || a[3] !== i.selected || a[4] !== s ? (c = {
		type: "button",
		role: "radio",
		"aria-checked": i.selected,
		disabled: i.disabled,
		"data-effort-row": !0,
		"data-effort-level": i.label,
		tabIndex: s,
		className: H$,
		onClick: i.onPick
	}, a[0] = i.disabled, a[1] = i.label, a[2] = i.onPick, a[3] = i.selected, a[4] = s, a[5] = c) : c = a[5];
	let l = c, u;
	a[6] === i.label ? u = a[7] : (u = /* @__PURE__ */ n("span", {
		className: "min-w-0 flex-1 truncate",
		children: i.label
	}), a[6] = i.label, a[7] = u);
	let d;
	a[8] !== o || a[9] !== i.isDefault || a[10] !== i.selected ? (d = i.selected ? /* @__PURE__ */ r(t, { children: [i.isDefault ? /* @__PURE__ */ n("span", {
		className: "sr-only",
		children: o("Default", { $context: "marks the default option" })
	}) : null, /* @__PURE__ */ n(gl, {
		"aria-hidden": "true",
		className: "size-3.5"
	})] }) : i.isDefault ? /* @__PURE__ */ n("span", {
		className: "text-muted-foreground/70 text-xs",
		children: o("Default", { $context: "marks the default option" })
	}) : null, a[8] = o, a[9] = i.isDefault, a[10] = i.selected, a[11] = d) : d = a[11];
	let f;
	a[12] !== u || a[13] !== d ? (f = /* @__PURE__ */ r(t, { children: [u, d] }), a[12] = u, a[13] = d, a[14] = f) : f = a[14];
	let p = f;
	if (!i.description) {
		let e;
		return a[15] !== p || a[16] !== l ? (e = /* @__PURE__ */ n("button", {
			...l,
			children: p
		}), a[15] = p, a[16] = l, a[17] = e) : e = a[17], e;
	}
	let m;
	a[18] === l ? m = a[19] : (m = /* @__PURE__ */ n("button", { ...l }), a[18] = l, a[19] = m);
	let h;
	a[20] !== p || a[21] !== m ? (h = /* @__PURE__ */ n(z$, {
		render: m,
		children: p
	}), a[20] = p, a[21] = m, a[22] = h) : h = a[22];
	let g;
	a[23] === i.description ? g = a[24] : (g = /* @__PURE__ */ n(V$, {
		side: "right",
		className: "max-w-56",
		children: i.description
	}), a[23] = i.description, a[24] = g);
	let _;
	return a[25] !== h || a[26] !== g ? (_ = /* @__PURE__ */ r(R$, { children: [h, g] }), a[25] = h, a[26] = g, a[27] = _) : _ = a[27], _;
}
function W$(e) {
	let t = e.key === "ArrowDown" || e.key === "ArrowUp";
	if (!t && (e.key.length !== 1 || e.key.trim() === "" || e.ctrlKey || e.altKey || e.metaKey || e.nativeEvent.isComposing) || !e.currentTarget.contains(e.target)) return;
	let n = Array.from(e.currentTarget.querySelectorAll("[data-effort-row]:not(:disabled)")), r = n.findIndex((e) => e === document.activeElement), i = t ? n[Math.min(n.length - 1, Math.max(0, r + (e.key === "ArrowDown" ? 1 : -1)))] : [...n.slice(r + 1), ...n.slice(0, r + 1)].find((t) => t.dataset.effortLevel?.toLowerCase().startsWith(e.key.toLowerCase()));
	i && (e.preventDefault(), e.stopPropagation(), i.focus(), i.scrollIntoView({ block: "nearest" }));
}
function G$(t) {
	let i = e(15), a;
	if (i[0] !== t.levels || i[1] !== t.selectedId) {
		let e;
		i[3] === t.selectedId ? e = i[4] : (e = (e) => e.id === t.selectedId, i[3] = t.selectedId, i[4] = e), a = t.levels.some(e), i[0] = t.levels, i[1] = t.selectedId, i[2] = a;
	} else a = i[2];
	let o = a, s = t.label, c;
	i[5] !== t.locked || i[6] !== t.lockedNote ? (c = t.locked && t.lockedNote ? /* @__PURE__ */ n("div", {
		className: "px-2 pb-1.5 text-muted-foreground/80 text-xs",
		children: t.lockedNote
	}) : null, i[5] = t.locked, i[6] = t.lockedNote, i[7] = c) : c = i[7];
	let l;
	i[8] !== t || i[9] !== o ? (l = t.levels.map((e, r) => /* @__PURE__ */ n(U$, {
		label: e.label,
		selected: e.id === t.selectedId,
		tabStop: o ? e.id === t.selectedId : r === 0,
		description: e.description,
		isDefault: e.isDefault,
		disabled: t.locked,
		onPick: () => t.onSelect(e.id)
	}, e.id)), i[8] = t, i[9] = o, i[10] = l) : l = i[10];
	let u;
	return i[11] !== t.label || i[12] !== c || i[13] !== l ? (u = /* @__PURE__ */ r("div", {
		role: "radiogroup",
		"aria-label": s,
		className: "flex flex-col gap-0.5",
		children: [c, l]
	}), i[11] = t.label, i[12] = c, i[13] = l, i[14] = u) : u = i[14], u;
}
function K$() {
	let t = e(1), r;
	return t[0] === Symbol.for("react.memo_cache_sentinel") ? (r = /* @__PURE__ */ n("div", {
		className: "flex h-8 items-center px-2 text-muted-foreground text-sm",
		children: /* @__PURE__ */ n(bc, { children: "No effort levels" })
	}), t[0] = r) : r = t[0], r;
}
function q$(i) {
	let a = e(25), o;
	a[0] !== i.heading || a[1] !== i.levels || a[2] !== i.levelsLabel || a[3] !== i.locked || a[4] !== i.lockedNote || a[5] !== i.onSelect || a[6] !== i.selectedId ? (o = i.levels && i.levels.length > 0 ? /* @__PURE__ */ n(G$, {
		label: i.levelsLabel ?? i.heading,
		levels: i.levels,
		selectedId: i.selectedId,
		onSelect: i.onSelect ?? J$,
		locked: i.locked,
		lockedNote: i.lockedNote
	}) : null, a[0] = i.heading, a[1] = i.levels, a[2] = i.levelsLabel, a[3] = i.locked, a[4] = i.lockedNote, a[5] = i.onSelect, a[6] = i.selectedId, a[7] = o) : o = a[7];
	let s = o, c = i.children !== void 0 && i.children !== null, l;
	a[8] === i.heading ? l = a[9] : (l = /* @__PURE__ */ n("span", {
		className: "text-muted-foreground",
		children: i.heading
	}), a[8] = i.heading, a[9] = l);
	let u;
	a[10] === i.modelLabel ? u = a[11] : (u = /* @__PURE__ */ n("span", {
		className: "ms-auto min-w-0 truncate text-muted-foreground text-xs",
		children: i.modelLabel
	}), a[10] = i.modelLabel, a[11] = u);
	let d;
	a[12] !== l || a[13] !== u ? (d = /* @__PURE__ */ n("div", {
		className: "shrink-0 px-3 pt-2.5",
		children: /* @__PURE__ */ r("div", {
			className: "flex h-8.25 -translate-y-px items-center gap-2 border-b border-border/70 pb-1.5 text-sm",
			children: [l, u]
		})
	}), a[12] = l, a[13] = u, a[14] = d) : d = a[14];
	let f;
	a[15] !== c || a[16] !== s || a[17] !== i.children ? (f = c ? i.children : s ? null : /* @__PURE__ */ n(K$, {}), a[15] = c, a[16] = s, a[17] = i.children, a[18] = f) : f = a[18];
	let p;
	a[19] !== s || a[20] !== f ? (p = /* @__PURE__ */ r("div", {
		className: "flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto overscroll-contain px-2 pt-2.5 pb-1.5",
		onKeyDownCapture: W$,
		children: [s, f]
	}), a[19] = s, a[20] = f, a[21] = p) : p = a[21];
	let m;
	return a[22] !== d || a[23] !== p ? (m = /* @__PURE__ */ r(t, { children: [d, p] }), a[22] = d, a[23] = p, a[24] = m) : m = a[24], m;
}
function J$() {}
// ../../apps/web/src/components/chat/providerIconUtils.ts
function Y$(e) {
	return e.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
function X$(e, t) {
	let n = t?.trim();
	if (!n) return e;
	let r = RegExp(`^${Y$(n)}(?:\\s*[.:/-]\\s*|\\s+)`, "iu");
	return e.replace(r, "").trim() || e;
}
function Z$(e, t) {
	return X$(t?.preferShortName && e.shortName ? e.shortName : e.name, e.subProvider);
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/floating-ui-react/hooks/gridNavigation.mjs
function Q$(e, t, n, r, i, a, o, s, c, l = 2) {
	let u = Jf(n.current, {
		event: e,
		orientation: r,
		loopFocus: i,
		rtl: a,
		cols: l,
		disabledIndices: o,
		minIndex: s,
		maxIndex: c,
		prevIndex: t > c ? s : t,
		stopEvent: !0
	});
	return Uf(n.current, u) ? void 0 : u;
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/combobox/root/ComboboxRootContext.mjs
var $$ = /*#__PURE__*/ i.createContext(void 0), e1 = /*#__PURE__*/ i.createContext(void 0), t1 = /*#__PURE__*/ i.createContext(void 0), n1 = /*#__PURE__*/ i.createContext(!1), r1 = /*#__PURE__*/ i.createContext("");
function i1() {
	let e = i.useContext($$);
	if (!e) throw Error(Fl(22));
	return e;
}
function a1() {
	let e = i.useContext(e1);
	if (!e) throw Error(Fl(23));
	return e;
}
function o1() {
	let e = i.useContext(t1);
	if (!e) throw Error(Fl(24));
	return e;
}
function s1() {
	return i.useContext(r1);
}
function c1() {
	return i.useContext(n1);
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/combobox/store.mjs
var l1 = {
	id: (e) => e.id,
	labelId: (e) => e.labelId,
	items: (e) => e.items,
	selectedValue: (e) => e.selectedValue,
	hasSelectionChips: (e) => {
		let t = e.selectedValue;
		return Array.isArray(t) && t.length > 0;
	},
	hasSelectedValue: (e) => {
		let { selectedValue: t, selectionMode: n } = e;
		return t == null ? !1 : n === "multiple" && Array.isArray(t) ? t.length > 0 : !0;
	},
	hasNullItemLabel: (e, t) => t ? yQ(e.items) : !1,
	open: (e) => e.open,
	mounted: (e) => e.mounted,
	forceMounted: (e) => e.forceMounted,
	inline: (e) => e.inline,
	activeIndex: (e) => e.activeIndex,
	selectedIndex: (e) => e.selectedIndex,
	isActive: (e, t) => e.activeIndex === t,
	isSelected: (e, t) => {
		let n = e.isItemEqualToValue, r = e.selectedValue;
		return Array.isArray(r) ? r.some((e) => e$(t, e, n)) : e$(t, r, n);
	},
	transitionStatus: (e) => e.transitionStatus,
	popupProps: (e) => e.popupProps,
	listProps: (e) => e.listProps,
	inputProps: (e) => e.inputProps,
	triggerProps: (e) => e.triggerProps,
	itemRoot: (e) => e.itemRoot,
	positionerElement: (e) => e.positionerElement,
	listElement: (e) => e.listElement,
	popupId: (e) => e.popupId,
	triggerElement: (e) => e.triggerElement,
	inputElement: (e) => e.inputElement,
	inputGroupElement: (e) => e.inputGroupElement,
	popupSide: (e) => e.popupSide,
	openMethod: (e) => e.openMethod,
	inputInsidePopup: (e) => e.inputInsidePopup,
	inputOwnsFormValue: (e) => e.inputOwnsFormValue,
	selectionMode: (e) => e.selectionMode,
	name: (e) => e.name,
	form: (e) => e.form,
	disabled: (e) => e.disabled,
	readOnly: (e) => e.readOnly,
	required: (e) => e.required,
	grid: (e) => e.grid,
	virtualized: (e) => e.virtualized,
	itemToStringLabel: (e) => e.itemToStringLabel,
	isItemEqualToValue: (e) => e.isItemEqualToValue,
	modal: (e) => e.modal,
	autoHighlight: (e) => e.autoHighlight
};
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/combobox/root/utils/index.mjs
function u1(e) {
	return e == null ? void 0 : `${e}-popup`;
}
function d1(e, t) {
	return (n, r) => n != null && e.contains(n, r, t);
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/combobox/root/utils/useFilter.mjs
var f1 = CQ;
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/utils/scrollable.mjs
function p1(e, t = !1) {
	let { overflowY: n } = Eu(e);
	return n !== "auto" && n !== "scroll" ? !1 : t ? e.clientHeight > 0 : e.scrollHeight > e.clientHeight;
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/combobox/root/utils/constants.mjs
var m1 = Symbol("none"), h1 = {
	value: m1,
	index: -1
};
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/combobox/items/itemCollection.mjs
function g1(e, t, n) {
	let r = e.get(t);
	if (r !== void 0 || n === $Q) return r;
	for (let [r, i] of e) if (e$(r, t, n)) return i;
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/combobox/root/AriaCombobox.mjs
function _1(e) {
	let { id: t, onOpenChangeComplete: a, defaultSelectedValue: o = null, selectedValue: s, onSelectedValueChange: c, defaultInputValue: l, inputValue: u, open: d, defaultOpen: f = !1, selectionMode: p, onItemHighlighted: m, name: h, form: g, disabled: _ = !1, readOnly: v = !1, required: y = !1, inputRef: b, grid: x = !1, items: S, filteredItems: C, filter: w, filterQuery: T, openOnInputClick: E = !0, autoHighlight: D = !1, keepHighlight: O = !1, highlightItemOnHover: k = !0, loopFocus: ee = !0, itemToStringLabel: A, itemToStringValue: j, isItemEqualToValue: M = $Q, virtualized: te = !1, inline: N = !1, fillInputOnItemPress: P = !0, modal: ne = !1, limit: re = -1, autoComplete: ie = "list", formAutoComplete: ae, locale: oe, submitOnItemClick: F = !1 } = e, { clearErrors: se } = BQ(), { setDirty: ce, validityData: le, setFilled: ue, name: de, disabled: fe, setTouched: pe, setFocused: me, validationMode: he, validation: ge } = RQ(), _e = Fg(), ve = UQ({ id: t }), ye = f1({ locale: oe }), be = Array.isArray(S) ? null : S;
	if (be && typeof be.label != "function") throw Error(Fl(100));
	let xe = be ? be.data : S, Se = be?.value, Ce = Se ? void 0 : xe, we = i.useMemo(() => {
		if (!C || !Se) return;
		let e = vQ(C), t = e.map(Se), n;
		return {
			values: t,
			findItem(r, i) {
				if (!n) {
					n = /* @__PURE__ */ new Map();
					for (let r = 0; r < t.length; r += 1) n.has(t[r]) || n.set(t[r], e[r]);
				}
				return g1(n, r, i);
			}
		};
	}, [C, Se]), Te = i.useMemo(() => be ? (e) => be.label(e, M, (e) => {
		let t = we?.findItem(e, M);
		return t == null ? bQ(e, A) : be.itemLabel(t);
	}) : A, [
		be,
		A,
		we,
		M
	]), Ee = i.useMemo(() => be ? Object.assign((e) => be.itemLabel(e), { selected: (e) => bQ(e, Te) }) : A, [
		be,
		Te,
		A
	]);
	function De(e) {
		return bQ(e, Te);
	}
	let [Oe, ke] = i.useState(!1), [Ae, je] = i.useState(null), Me = i.useRef(Ae), Ne = i.useRef([]), Pe = i.useRef([]), Fe = i.useRef(null), Ie = i.useRef(null), Le = i.useRef(null), Re = i.useRef(null), ze = i.useRef(null), Be = i.useRef(!1), Ve = i.useRef(null), He = i.useRef(null), Ue = i.useRef(null), We = i.useRef(h1), Ge = i.useRef(null), Ke = i.useRef([]), qe = i.useRef(null), Je = fe || _, Ye = de ?? h, Xe = p === "multiple", Ze = p === "single", Qe = u !== void 0 || l !== void 0, $e = xe !== void 0, et = C !== void 0, tt;
	tt = D === "always" ? "always" : D ? "input-change" : !1;
	let [nt, rt] = EZ({
		controlled: s,
		default: Xe ? o ?? Ml : o,
		name: "Combobox",
		state: "selectedValue"
	}), it = i.useMemo(() => w === null ? () => !0 : w === void 0 ? d1(ye, Ee) : w, [
		w,
		ye,
		Ee
	]), at = Cl(() => Qe ? l ?? "" : Ze ? De(nt) : "").current, [ot, st] = EZ({
		controlled: u,
		default: at,
		name: "Combobox",
		state: "inputValue"
	}), [ct, lt] = EZ({
		controlled: d,
		default: f,
		name: "Combobox",
		state: "open"
	}), ut = _Q(xe), dt = !ct && Ae !== null ? Ae : String(ot).trim(), ft = Ze ? De(nt) : "", pt = Ze && !Oe && dt !== "" && ft.length === dt.length && ye.contains(ft, dt), mt = pt ? "" : T ?? dt, ht = $e && et && pt && (!be || be.hasValue(nt, M)), gt = i.useMemo(() => xe ? vQ(xe) : Ml, [xe]), _t = i.useMemo(() => {
		if (C && !ht) return C;
		if (!xe) return Ml;
		if (ut) {
			let e = xe, t = [], n = 0;
			for (let r of e) {
				if (re > -1 && n >= re) break;
				let e = re > -1 ? re - n : Infinity, i = mt === "" ? r.items.slice(0, e) : [];
				if (mt !== "") for (let t of r.items) {
					if (i.length >= e) break;
					it(t, mt, Ee) && i.push(t);
				}
				if (i.length > 0) {
					let e = {
						...r,
						items: i
					};
					t.push(e), n += i.length;
				}
			}
			return t;
		}
		if (mt === "") return re > -1 ? gt.slice(0, re) : gt;
		let e = [];
		for (let t of gt) {
			if (re > -1 && e.length >= re) break;
			it(t, mt, Ee) && e.push(t);
		}
		return e;
	}, [
		C,
		ht,
		xe,
		ut,
		mt,
		re,
		it,
		Ee,
		gt
	]), vt = i.useMemo(() => {
		if (we && _t === C) return we.values;
		let e = vQ(_t);
		return Se ? e.map((e) => Se(e)) : e;
	}, [
		_t,
		C,
		we,
		Se
	]), yt = Cl(() => {
		let e = null;
		return N && ct && $e && p !== "none" && (e = a$(vt, nt, M, Xe)), new Om({
			id: ve,
			labelId: void 0,
			selectedValue: nt,
			open: ct,
			items: Ce,
			selectionMode: p,
			name: Ye,
			form: g,
			disabled: Je,
			readOnly: v,
			required: y,
			grid: x,
			virtualized: te,
			openOnInputClick: E,
			itemToStringLabel: Te,
			isItemEqualToValue: M,
			modal: ne,
			autoHighlight: tt,
			submitOnItemClick: F,
			hasInputValue: Qe,
			mounted: !1,
			forceMounted: !1,
			transitionStatus: "idle",
			inline: N,
			activeIndex: null,
			selectedIndex: e,
			popupProps: {},
			listProps: {},
			inputProps: {},
			triggerProps: {},
			itemRoot: {
				props: Nl,
				id: ve,
				selectionMode: p,
				disabled: Je,
				readOnly: v,
				isItemEqualToValue: M
			},
			positionerElement: null,
			listElement: null,
			popupId: void 0,
			triggerElement: null,
			inputElement: null,
			inputGroupElement: null,
			popupSide: null,
			openMethod: null,
			inputInsidePopup: !0,
			inputOwnsFormValue: p === "none"
		}, {
			onOpenChangeComplete: jl,
			setOpen: jl,
			setInputValue: jl,
			setSelectedValue: jl,
			setIndices: jl,
			handleSelection: jl,
			forceMount: jl,
			requestSubmit: jl,
			listRef: Ne,
			labelsRef: Pe,
			popupRef: Fe,
			emptyRef: ze,
			inputRef: Ie,
			startDismissRef: Le,
			endDismissRef: Re,
			chipsContainerRef: Ve,
			clearRef: He,
			valuesRef: Ke,
			pointerDownItemRef: qe,
			selectionEventRef: Ue
		}, l1);
	}).current, bt = p === "none" ? ot : nt, xt = i.useMemo(() => p === "none" ? bt : Array.isArray(nt) ? nt.map((e) => xQ(e, j)) : xQ(nt, j), [
		bt,
		j,
		p,
		nt
	]), St = L(m), Ct = L(a), wt = yt.useState("activeIndex"), Tt = yt.useState("selectedIndex"), Et = yt.useState("positionerElement"), Dt = yt.useState("listElement"), Ot = yt.useState("triggerElement"), kt = yt.useState("inputElement"), At = yt.useState("inputGroupElement"), jt = yt.useState("inline"), Mt = yt.useState("inputInsidePopup"), Nt = yt.useState("inputOwnsFormValue"), Pt = Ze && !Mt && ot === ft, Ft = $d(Ot), { openMethod: It, triggerProps: Lt } = oQ(ct), Rt = L(() => xt);
	GQ(Mt ? Ft : Ie, ve, bt, Rt, !Je, h);
	let zt = L(() => {
		xe ? Pe.current = vt.map(De) : yt.set("forceMounted", !0);
	}), Bt = L((e, t, n, r) => {
		if (t === -1) {
			if (We.current === h1) return;
			We.current = h1;
		} else We.current = {
			value: e,
			index: t
		};
		St(e, Sd(n, r, { index: t }));
	}), Vt = L((e) => {
		let t = {};
		e.activeIndex !== void 0 && (t.activeIndex = e.activeIndex), e.selectedIndex !== void 0 && (t.selectedIndex = e.selectedIndex), yt.update(t);
		let n = e.activeIndex;
		if (n === void 0) return;
		let r = e.type || "none";
		n === null ? Bt(void 0, -1, r, e.event) : Bt(Ke.current[n], n, r, e.event);
	}), Ht = L((t, n) => {
		if (e.onInputValueChange?.(t, n), !n.isCanceled) {
			if (Be.current = n.reason === Md, n.reason === "input-change") {
				ct && Ae !== null && je(null);
				let e = n.event, r = e.inputType;
				if (e.type === "compositionend" || r != null && r !== "" && r !== "insertReplacementText") {
					let e = t.trim() !== "";
					e && ke(!0), Ge.current = { hasQuery: e };
					let n = yt.state.listElement;
					if (!yt.state.virtualized && n) {
						let e = Fe.current;
						for (let t of Au(n.firstElementChild ?? n)) {
							if (!pu(t) || (e ? !Nu(e, t) : t.getAttribute("role") === "dialog")) break;
							if (p1(t)) {
								t.scrollTop = 0;
								break;
							}
						}
					}
					e && tt && yt.state.activeIndex == null && (ct || jt) && yt.set("activeIndex", 0);
				}
			} else n.reason === "input-clear" && t === "" && yt.state.inputInsidePopup && (Ge.current = {
				hasQuery: !1,
				selection: !0
			});
			st(t);
		}
	}), Ut = L((e) => {
		let t = !e && Mt && !jt && ot !== "" && (String(ot).trim() === Ae || ot === ft);
		!e && (t || ot === "" || Pt) && ke(!1), je(null), t && Ht("", xd(Md));
	}), [Wt, Gt] = i.useState(!1), Kt = L((t, n) => {
		if (ct === t) return;
		n.reason === "escape-key" && $e && vt.length === 0 && !ze.current && n.allowPropagation();
		let r = n, i = mm(r);
		if (e.onOpenChange?.(t, r), Ge.current?.hasQuery && n.reason === "input-change" === n.isCanceled && (Ge.current = null), !n.isCanceled && (t && Ae !== null && Ut(n.reason === jd), !t && Oe && (Ze ? (jt || je(dt), dt === "" && ke(!1)) : Xe && (jt || je(dt), Mt && Vt({ activeIndex: null }), (!Mt || jt) && Ht("", xd(Md, n.event, void 0, { isItemPress: n.reason === Od })))), t || Gt(i()), lt(t), !t && Mt && (n.reason === "focus-out" || n.reason === "outside-press") && (pe(!0), me(!1), he === "onBlur"))) {
			let e = p === "none" ? ot : nt;
			ge.commit(e);
		}
	}), qt = L((e, t) => {
		c?.(e, t), !t.isCanceled && (rt(e), (p === "none" && Fe.current && P || Ze && !yt.state.inputInsidePopup) && Ht(De(e), xd(t.reason, t.event)));
	}), Jt = L((e, t) => {
		let n = Fu(e), r = Ue.current ?? e;
		Ue.current = null;
		let i = xd(Od, r), a = Pu(n, "a")?.getAttribute("href");
		if (a) a.startsWith("#") && Kt(!1, i);
		else if (Xe) {
			let e = Array.isArray(nt) ? nt : [], n = n$(e, t, M), r = n ? s$(e, t, M) : [...e, t];
			if (qt(r, i), i.isCanceled || !(Ie.current && Ie.current.value.trim() !== "")) return;
			if (yt.state.inputInsidePopup) {
				Ht("", xd(Md, i.event, void 0, { isItemPress: !0 }));
				let e = Ge.current;
				e && !n && (e.toggledValue = t);
			} else Kt(!1, i);
		} else {
			if (qt(t, i), i.isCanceled) return;
			Kt(!1, i);
		}
	}), Yt = L(() => {
		let e = ge.inputRef.current?.form ?? yt.state.inputElement?.form;
		e && typeof e.requestSubmit == "function" && e.requestSubmit();
	}), Xt = L(() => {
		if (Ct?.(!1), ke(!1), je(null), Vt(p === "none" ? {
			activeIndex: null,
			selectedIndex: null
		} : { activeIndex: null }), Xe && Ie.current && Ie.current.value !== "" && !Be.current && Ht("", xd(Md)), Ze) {
			if (yt.state.inputInsidePopup) Ie.current && Ie.current.value !== "" && Ht("", xd(Md));
			else {
				let e = De(nt);
				Ie.current && Ie.current.value !== e && Ht(e, xd(e === "" ? Md : Cd));
			}
		}
	}), Zt = i.useMemo(() => jt && Et ? { current: Pu(Et, "[role=\"dialog\"]") } : Fe, [jt, Et]), { mounted: Qt, transitionStatus: $t, forceUnmount: en } = sm({
		open: ct,
		ref: Zt,
		preventUnmountOnClose: Wt,
		setPreventUnmountOnClose: Gt,
		onUnmount: Xt
	});
	i.useImperativeHandle(e.actionsRef, () => ({
		unmount: en,
		close: () => Kt(!1, xd(Vd))
	}), [en, Kt]), I(function() {
		let e = Me.current !== null && Ae === null;
		if (Me.current = Ae, ct && (!e || !$e) || (ct || (qe.current = null), p === "none")) return;
		let t = $e ? vt : Ke.current;
		Vt({ selectedIndex: a$(t, nt, M, Xe) });
	}, [
		ct,
		Ae,
		nt,
		p,
		Xe,
		$e,
		vt,
		M,
		Vt
	]), I(() => {
		xe && (Ke.current = vt, Ne.current.length = vt.length);
	}, [xe, vt]), I(() => {
		!ct && Ge.current?.hasQuery && (Ge.current = null);
	}, [ct]), I(() => {
		if (!ct && jt && Zt.current) {
			Ge.current = null;
			return;
		}
		let e = $e || et ? vt : Ke.current, t = Ge.current;
		if (t) {
			let n = ct || jt || yt.state.positionerElement?.hidden === !1;
			if (t.hasQuery) {
				let t = Ie.current;
				!tt || String(ot).trim() === "" || jt && tt !== "always" && (!t || Mu(t.ownerDocument) !== t) ? Ge.current = null : n && (e[0] !== void 0 || !$e && !et) && (yt.set("activeIndex", 0), Ge.current = null);
			} else if (String(ot).trim() === "" && (Ge.current = null, n)) {
				let e = t.selection;
				tt === "always" && !e && yt.state.selectionMode === "none" && yt.set("activeIndex", 0), queueMicrotask(() => {
					if (!yt.state.open && (!yt.state.inline || Zt.current) || Ie.current && Ie.current.value.trim() !== "") return;
					let n = yt.state.selectedValue, r = yt.state.selectionMode === "multiple";
					if (r && Array.isArray(n) ? n.length > 0 : yt.state.selectionMode !== "none" && n != null) {
						let e = $e || et ? vt : Ke.current, i = r$(e, t.toggledValue, yt.state.isItemEqualToValue);
						yt.set("activeIndex", i === -1 ? a$(e, n, yt.state.isItemEqualToValue, r) : i);
					} else e ? yt.set("activeIndex", null) : tt === "always" && yt.set("activeIndex", 0);
				});
			}
		}
		if (!ct && !jt) return;
		let n = yt.state.activeIndex;
		if (n == null) {
			if (tt === "always" && e.length > 0) {
				yt.set("activeIndex", 0);
				return;
			}
			Bt(void 0, -1, Cd);
			return;
		}
		if (n >= e.length) {
			Bt(void 0, -1, Cd), yt.set("activeIndex", null);
			return;
		}
		let r = e[n], i = We.current.value, a = i !== m1 && e$(r, i, yt.state.isItemEqualToValue);
		We.current.index === n && a || Bt(r, n, Cd);
	}, [
		wt,
		tt,
		Bt,
		et,
		$e,
		vt,
		jt,
		ct,
		Zt,
		yt,
		ot
	]), I(() => {
		ue(p === "none" ? String(ot) !== "" : Xe ? Array.isArray(nt) && nt.length > 0 : nt != null);
	}, [
		ue,
		p,
		ot,
		nt,
		Xe
	]), i.useEffect(() => {
		$e && tt && vt.length === 0 && Vt({ activeIndex: null });
	}, [
		$e,
		tt,
		vt.length,
		Vt
	]);
	function tn() {
		ct && dt !== "" && dt !== String(at) && !Pt && ke(!0);
	}
	function nn() {
		ct && Ae !== null && Ut(!1);
	}
	let rn = !1;
	function an() {
		!rn && ot !== ft && (rn = !0, Ht(ft, xd(Cd)));
	}
	function on() {
		p !== "none" && (se(Ye), ce(t$(nt, le.initialValue, M)), ge.change(nt), Ze && !Qe && !Mt && an());
	}
	function sn() {
		Ze && !Qe && !Mt && !Oe && an();
	}
	function cn() {
		p === "none" && (se(Ye), ce(ot !== le.initialValue), ge.change(ot));
	}
	iQ(dt, tn), iQ(ct, nn), iQ(nt, on), iQ(ft, sn), iQ(xe, sn), iQ(ot, cn);
	let ln = zm({
		open: jt ? !0 : ct,
		onOpenChange: Kt,
		elements: {
			reference: Mt ? Ot : kt,
			floating: Et
		}
	}), un = x ? "grid" : "listbox", dn = ct || jt, fn = dn ? "true" : "false", pn = i.useMemo(() => {
		let e = kt?.tagName === "INPUT", t = kt == null || e, n = t || dn, r = t ? {
			autoComplete: "off",
			spellCheck: "false",
			autoCorrect: "off",
			autoCapitalize: "none"
		} : {};
		return n && (r.role = "combobox", r["aria-expanded"] = fn, r["aria-haspopup"] = un, r["aria-controls"] = dn ? Dt?.id : void 0, r["aria-autocomplete"] = v ? "none" : ie), {
			reference: r,
			floating: { role: "presentation" }
		};
	}, [
		kt,
		dn,
		fn,
		un,
		Dt?.id,
		ie,
		v
	]), mn = qp(ln, {
		enabled: !Je && E,
		event: "mousedown-only",
		toggle: !1,
		touchOpenDelay: Mt ? 0 : 100,
		reason: Nd
	}), hn = $p(ln, {
		enabled: !Je && !jt,
		outsidePressEvent: {
			mouse: "sloppy",
			touch: "intentional"
		},
		bubbles: jt ? !0 : void 0,
		outsidePress(e) {
			let t = Fu(e);
			return !Nu(Ot, t) && !Nu(He.current, t) && !Nu(Ve.current, t) && !Nu(At, t);
		}
	}), gn = nh(ln, {
		enabled: !Je,
		id: ve,
		listRef: Ne,
		activeIndex: wt,
		selectedIndex: Tt,
		virtual: !0,
		loopFocus: ee,
		allowEscape: ee && !tt,
		focusItemOnOpen: Oe || p === "none" && !tt ? !1 : "auto",
		focusItemOnHover: k,
		resetOnPointerLeave: !O,
		orientation: x ? "horizontal" : void 0,
		rtl: _e === "rtl",
		disabledIndices: Ml,
		grid: x ? Q$ : void 0,
		onNavigate(e, t) {
			(t || ct || jt && e === null) && $t !== "ending" && Vt({
				activeIndex: e,
				type: sQ(t),
				event: t?.nativeEvent
			});
		}
	}), _n = i.useMemo(() => hp(gn.reference, { onKeyDown(e) {
		x && yt.state.activeIndex == null && (e.key === "ArrowLeft" || e.key === "ArrowRight") && e.preventBaseUIHandler();
	} }, hn.reference, mn.reference, pn.reference), [
		gn.reference,
		hn.reference,
		mn.reference,
		pn.reference,
		x,
		yt
	]), vn = i.useMemo(() => hp(cm, hn.floating), [hn.floating]), yn = i.useMemo(() => hp(gn.floating, pn.floating), [gn.floating, pn.floating]), bn = i.useMemo(() => {
		let e = gn.item;
		return {
			props: e ? {
				...e,
				onFocus: void 0
			} : Nl,
			id: ve,
			selectionMode: p,
			disabled: Je,
			readOnly: v,
			isItemEqualToValue: M
		};
	}, [
		gn.item,
		ve,
		p,
		Je,
		v,
		M
	]);
	yt.useContextCallback("setOpen", Kt), yt.useContextCallback("setInputValue", Ht), yt.useContextCallback("setSelectedValue", qt), yt.useContextCallback("setIndices", Vt), yt.useContextCallback("handleSelection", Jt), yt.useContextCallback("forceMount", zt), yt.useContextCallback("requestSubmit", Yt), yt.useContextCallback("onOpenChangeComplete", a), ZQ(() => {
		yt.update({
			inline: N,
			popupProps: vn,
			listProps: yn,
			inputProps: _n,
			triggerProps: Lt,
			itemRoot: bn
		});
	});
	let xn = {
		id: ve,
		selectedValue: nt,
		open: ct,
		mounted: Qt,
		transitionStatus: $t,
		items: Ce,
		inline: N,
		popupProps: vn,
		listProps: yn,
		inputProps: _n,
		triggerProps: Lt,
		itemRoot: bn,
		openMethod: It,
		selectionMode: p,
		name: Ye,
		form: g,
		disabled: Je,
		readOnly: v,
		required: y,
		grid: x,
		virtualized: te,
		openOnInputClick: E,
		itemToStringLabel: Te,
		modal: ne,
		autoHighlight: tt,
		isItemEqualToValue: M,
		submitOnItemClick: F,
		hasInputValue: Qe
	};
	I(() => {
		yt.update({
			...xn,
			inputOwnsFormValue: p === "none" && (N || !yt.state.inputInsidePopup)
		});
	}, [yt, ...Object.values(xn)]);
	let Sn = qd(b, ge.inputRef), Cn = i.useMemo(() => ({
		query: dt,
		hasItems: $e,
		filteredItems: _t,
		flatFilteredValues: vt
	}), [
		dt,
		$e,
		_t,
		vt
	]), wn = i.useMemo(() => Array.isArray(bt) ? "" : xQ(bt, j), [bt, j]), Tn = Xe && Array.isArray(nt) && nt.length > 0, En = Xe || p === "none" && Nt ? void 0 : Ye, Dn = i.useMemo(() => !Xe || !Array.isArray(nt) || !Ye ? null : nt.map((e) => {
		let t = xQ(e, j);
		return /*#__PURE__*/ n("input", {
			type: "hidden",
			form: g,
			name: Ye,
			value: t,
			disabled: Je
		}, t);
	}), [
		Xe,
		nt,
		g,
		Ye,
		j,
		Je
	]), On = /*#__PURE__*/ r(i.Fragment, { children: [
		e.children,
		/*#__PURE__*/ n("input", {
			...ge.getValidationProps(Je, {
				onFocus() {
					Mt ? Ot?.focus() : (Ie.current || Ot)?.focus();
				},
				onChange(e) {
					if (e.nativeEvent.defaultPrevented || Je || v) return;
					let t = e.currentTarget.value, n = t.toLowerCase(), r = xd(Cd, e.nativeEvent), i = () => Ke.current.findIndex((e) => xQ(e, j).toLowerCase() === n || De(e).toLowerCase() === n);
					function a() {
						if (Xe) return;
						if (p === "none") {
							Ht(t, r);
							return;
						}
						let e = i();
						e === -1 && (e = Ke.current.findIndex((e, t) => {
							let r = Pe.current[t];
							return r != null && r.toLowerCase() === n;
						}));
						let a = e === -1 ? void 0 : Ke.current[e];
						a != null && qt?.(a, r);
					}
					Ze && (zt(), xe && i() === -1 && yt.set("forceMounted", !0)), queueMicrotask(a);
				}
			}),
			id: ve && En == null ? `${ve}-hidden-input` : void 0,
			form: g,
			name: En,
			autoComplete: ae,
			disabled: Je,
			required: y && !Tn,
			readOnly: v,
			value: wn,
			ref: Sn,
			style: En ? mf : pf,
			tabIndex: -1,
			"aria-hidden": !0,
			suppressHydrationWarning: !0
		}),
		Dn
	] });
	return /*#__PURE__*/ n($$.Provider, {
		value: yt,
		children: /*#__PURE__*/ n(e1.Provider, {
			value: ln,
			children: /*#__PURE__*/ n(n1.Provider, {
				value: $e,
				children: /*#__PURE__*/ n(t1.Provider, {
					value: Cn,
					children: /*#__PURE__*/ n(r1.Provider, {
						value: ot,
						children: On
					})
				})
			})
		})
	});
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/combobox/root/ComboboxRoot.mjs
function v1(e) {
	let { multiple: t = !1, defaultValue: r, value: i, onValueChange: a, autoComplete: o, ...s } = e;
	return /*#__PURE__*/ n(_1, {
		...s,
		selectionMode: t ? "multiple" : "single",
		selectedValue: i,
		defaultSelectedValue: r,
		onSelectedValueChange: a,
		formAutoComplete: o
	});
}
var y1 = "data-popup-side", b1 = "data-list-empty", x1 = {
	...id,
	...FQ,
	popupSide: (e) => e ? { [y1]: e } : null,
	listEmpty: (e) => e ? { [b1]: "" } : null
}, S1 = /*#__PURE__*/ i.createContext(void 0);
function C1() {
	return i.useContext(S1);
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/combobox/positioner/ComboboxPositionerContext.mjs
var w1 = /*#__PURE__*/ i.createContext(void 0);
function T1(e) {
	let t = i.useContext(w1);
	if (t === void 0 && !e) throw Error(Fl(21));
	return t;
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/combobox/utils/ComboboxInternalDismissButton.mjs
var E1 = /*#__PURE__*/ i.forwardRef(function(e, t) {
	let r = i1(), { buttonRef: i, getButtonProps: a } = jZ({ native: !1 }), o = qd(t, i);
	function s(e) {
		r.context.setOpen(!1, xd(kd, e.nativeEvent, e.currentTarget));
	}
	let c = a({ onClick: s });
	return /*#__PURE__*/ n("span", {
		ref: o,
		...c,
		"aria-label": "Dismiss",
		tabIndex: void 0,
		style: mf
	});
});
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/combobox/utils/parts.mjs
function D1(e) {
	let t = e.useState("mounted"), n = e.useState("popupSide"), r = e.useState("positionerElement");
	return t && r ? n : null;
}
function O1() {
	return o1().filteredItems.length === 0;
}
function k1(e) {
	return e === "rtl" ? ["ArrowRight", "ArrowLeft"] : ["ArrowLeft", "ArrowRight"];
}
function A1(e, t, n) {
	let r = e.context.listRef.current[t];
	r && (e.context.selectionEventRef.current = n, r.click(), e.context.selectionEventRef.current = null);
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/combobox/input/ComboboxInput.mjs
var j1 = /*#__PURE__*/ i.forwardRef(function(e, t) {
	let { render: a, className: o, disabled: s = !1, id: c, style: l, ...u } = e, { state: d, disabled: f, setTouched: p, validationMode: m, validation: h } = RQ(), { labelId: g } = HQ(), _ = C1(), v = !!T1(!0), y = i1(), b = s1(), x = Fg(), S = y.useState("required"), C = y.useState("disabled"), w = y.useState("readOnly"), T = y.useState("name"), E = y.useState("form"), D = y.useState("selectionMode"), O = y.useState("autoHighlight"), k = y.useState("inputProps"), ee = y.useState("triggerProps"), A = y.useState("open"), j = y.useState("mounted"), M = y.useState("selectedValue"), te = y.useState("id"), N = y.useState("inline"), P = y.useState("modal"), ne = !!O, re = D1(y), ie = f || C || s, ae = O1(), oe = WQ(ie, y.context.inputRef), F = v || N, se = !F || P, ce = xg(c ?? (F ? void 0 : te)), le = v ? NQ : d, [ue, de] = i.useState(null), fe = i.useRef(!1), pe = i.useRef(null);
	I(() => {
		A || (pe.current = null);
	}, [A]);
	let me = D === "none" && !v, he = L((e) => {
		let t = v || y.state.inline;
		t && !y.state.hasInputValue && y.context.setInputValue("", xd(Cd)), y.update({
			inputElement: e,
			inputInsidePopup: t,
			inputOwnsFormValue: me
		});
	}), ge = v ? u : h.getValidationProps(ie, u);
	function _e(e) {
		y.context.setIndices({
			activeIndex: null,
			selectedIndex: null,
			type: sQ(e),
			event: e
		});
	}
	let ve = {
		...le,
		open: A,
		disabled: ie,
		readOnly: w,
		popupSide: re,
		listEmpty: ae
	};
	function ye(e) {
		if (!_) return;
		let t, n = _.chipsRef.current.length, [r] = k1(x);
		return e.key === r && (e.currentTarget.selectionStart ?? 0) === 0 && M.length > 0 && (e.preventDefault(), t = n > 0 ? n - 1 : void 0), t;
	}
	let be = Op("input", e, {
		state: ve,
		ref: [
			t,
			y.context.inputRef,
			he
		],
		props: [
			k,
			ee,
			{
				value: ue ?? b,
				"aria-readonly": w || void 0,
				"aria-required": S || void 0,
				"aria-labelledby": g,
				disabled: ie,
				readOnly: w,
				required: D === "none" ? S : void 0,
				form: E,
				...me && T && { name: T },
				id: ce,
				onFocus() {
					if (oe(!0), !N) return;
					let e = pe.current;
					pe.current = null, e != null && Object.hasOwn(y.context.valuesRef.current, e) && y.context.setIndices({ activeIndex: e });
				},
				onBlur() {
					p(!0), oe(!1);
					let e = y.state.activeIndex;
					if (N && e !== null && O !== "always" && (pe.current = e, y.context.setIndices({ activeIndex: null })), m === "onBlur") {
						let e = D === "none" ? b : M;
						h.commit(e);
					}
				},
				onCompositionStart(e) {
					Xl || (fe.current = !0, de(e.currentTarget.value));
				},
				onCompositionEnd(e) {
					fe.current = !1;
					let t = e.currentTarget.value;
					de(null), y.context.setInputValue(t, xd(jd, e.nativeEvent));
				},
				onChange(e) {
					let t = e.nativeEvent, n = t.inputType, r = !n || n === "insertReplacementText", i = fe.current || !r;
					function a(e) {
						!w && !ie && e && i && (y.context.setOpen(!0, xd(jd, t)), ne || _e(t));
					}
					if (fe.current) {
						let n = e.currentTarget.value;
						de(n), n === "" && !y.state.openOnInputClick && !y.state.inputInsidePopup && y.context.setOpen(!1, xd(Md, t));
						let r = n.trim(), i = ne && r !== "";
						a(r), A && y.state.activeIndex !== null && !i && _e(t);
						return;
					}
					let o = xd(jd, t);
					if (y.context.setInputValue(e.currentTarget.value, o), o.isCanceled) return;
					let s = e.currentTarget.value === "", c = xd(Md, t);
					s && !y.state.inputInsidePopup && (D === "single" && y.context.setSelectedValue(null, c), y.state.openOnInputClick || y.context.setOpen(!1, c)), a(e.currentTarget.value.trim()), A && y.state.activeIndex !== null && !ne && _e(t);
				},
				onKeyDown(e) {
					if (e.ctrlKey || e.shiftKey || e.altKey || e.metaKey) return;
					if (ie || w) {
						w && e.key === "Enter" && A && y.state.activeIndex !== null && tu(e);
						return;
					}
					let t = e.currentTarget, n = t.scrollWidth - t.clientWidth, r = x === "rtl";
					if (e.key === "Home") {
						tu(e);
						let n = $l && r ? t.value.length : 0;
						t.setSelectionRange(n, n), t.scrollLeft = 0;
						return;
					}
					if (e.key === "End") {
						tu(e);
						let i = $l && r ? 0 : t.value.length;
						t.setSelectionRange(i, i), t.scrollLeft = r ? -n : n;
						return;
					}
					if (!j && e.key === "Escape") {
						let t = D === "multiple" && Array.isArray(M) ? M.length === 0 : M === null, n = xd(Fd, e.nativeEvent), r = D === "multiple" ? [] : null;
						y.context.setInputValue("", n), y.context.setSelectedValue(r, n), t || y.state.inline || n.isPropagationAllowed || e.stopPropagation();
						return;
					}
					if (_ && e.key === "Backspace" && t.value === "" && Array.isArray(M) && M.length > 0) {
						let t = _.chipsRef.current.length, n = t > 0 ? t - 1 : M.length - 1, r = M.filter((e, t) => t !== n);
						_e(e.nativeEvent), y.context.setSelectedValue(r, xd(Cd, e.nativeEvent));
						return;
					}
					let i = ye(e);
					if (i !== void 0 && _?.chipsRef.current[i]?.focus(), e.which !== 229 && e.key === "Enter" && A) {
						let t = y.state.activeIndex, n = e.nativeEvent;
						if (t === null) {
							if (N) return;
							y.context.setOpen(!1, xd(Cd, n));
							return;
						}
						tu(e), A1(y, t, n);
					}
				}
			},
			ge
		],
		stateAttributesMapping: x1
	}), xe = v ? /*#__PURE__*/ n(LQ.Provider, {
		value: IQ,
		children: be
	}) : be;
	return /*#__PURE__*/ r(i.Fragment, { children: [A && se && /*#__PURE__*/ n(E1, { ref: y.context.startDismissRef }), xe] });
}), M1 = /*#__PURE__*/ i.forwardRef(function(e, t) {
	let { render: n, className: r, nativeButton: a = !0, disabled: o = !1, id: s, style: c, ...l } = e, { state: u, disabled: d, setTouched: f, validationMode: p, validation: m } = RQ(), { labelId: h } = HQ(), g = i1(), _ = g.useState("selectionMode"), v = g.useState("disabled"), y = g.useState("readOnly"), b = g.useState("required"), x = g.useState("positionerElement"), S = g.useState("listElement"), C = g.useState("popupId"), w = g.useState("triggerProps"), T = g.useState("inputInsidePopup"), E = g.useState("id"), D = g.useState("labelId"), O = g.useState("open"), k = g.useState("selectedValue"), ee = g.useState("activeIndex"), A = g.useState("selectedIndex"), j = g.useState("hasSelectedValue"), M = a1(), te = s1(), N = Vl(), P = d || v || o, ne = O1(), re = D1(g), ie = i.useRef(null), ae = WQ(P, ie);
	UQ({ id: T ? s : void 0 });
	let oe = T ? s ?? E : s, F = u$(h, D), se;
	O && T ? se = C ?? u1(E) : O && (se = S?.id);
	let ce = i.useRef("");
	function le(e) {
		ce.current = e.pointerType;
	}
	let { reference: ue } = rh(M, {
		enabled: !O && !y && !v && _ === "single",
		listRef: g.context.labelsRef,
		activeIndex: ee,
		selectedIndex: A,
		onMatch(e) {
			let t = g.context.valuesRef.current[e];
			t !== void 0 && g.context.setSelectedValue(t, xd(Cd));
		}
	}), { reference: de } = qp(M, {
		enabled: !v,
		event: "mousedown"
	}), { buttonRef: fe, getButtonProps: pe } = jZ({
		native: a,
		disabled: P
	}), me = {
		...u,
		readOnly: y,
		open: O,
		disabled: P,
		popupSide: re,
		listEmpty: ne,
		placeholder: _ !== "none" && !j
	};
	return Op("button", e, {
		ref: [
			t,
			fe,
			ie,
			L((e) => {
				g.set("triggerElement", e);
			})
		],
		state: me,
		props: [
			w,
			de,
			ue,
			{
				id: oe,
				tabIndex: T ? 0 : -1,
				role: T ? "combobox" : void 0,
				"aria-expanded": O,
				"aria-haspopup": T ? "dialog" : "listbox",
				"aria-controls": se,
				"aria-required": T && b || void 0,
				"aria-readonly": T && y || void 0,
				"aria-labelledby": F,
				onPointerDown: le,
				onPointerEnter: le,
				onFocus() {
					ae(!0), !P && N.start(0, g.context.forceMount);
				},
				onBlur(e) {
					if (!Nu(x, e.relatedTarget) && (f(!0), ae(!1), p === "onBlur")) {
						let e = _ === "none" ? te : k;
						m.commit(e);
					}
				},
				onMouseDown(e) {
					if (P || (T || M.set("domReferenceElement", e.currentTarget), g.context.forceMount(), ce.current !== "touch" && (g.context.inputRef.current?.focus(), T || e.preventDefault()), O)) return;
					let t = df(e.currentTarget);
					function n(e) {
						let t = g.state.triggerElement;
						if (!t) return;
						let n = Fu(e), r = g.state.positionerElement, i = g.state.listElement;
						Nu(t, n) || Nu(r, n) || Nu(i, n) || lQ(e, t) || g.context.setOpen(!1, xd(zd, e));
					}
					T && t.addEventListener("mouseup", n, { once: !0 });
				},
				onKeyDown(e) {
					(e.key === "ArrowDown" || e.key === "ArrowUp") && (tu(e), g.context.setOpen(!0, xd(Id, e.nativeEvent)), g.context.inputRef.current?.focus());
				}
			},
			m.getValidationProps(P, l),
			pe
		],
		stateAttributesMapping: x1
	});
}), N1 = /*#__PURE__*/ i.createContext(null);
function P1() {
	return i.useContext(N1);
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/combobox/collection/ComboboxCollection.mjs
function F1(e) {
	let { children: t } = e, { filteredItems: r } = o1(), a = P1(), o = a ? a.items : r;
	return /*#__PURE__*/ n(i.Fragment, { children: o.map(t) });
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/combobox/list/ComboboxList.mjs
var I1 = /*#__PURE__*/ i.forwardRef(function(e, t) {
	var r;
	let { render: a, className: o, style: s, children: c, ...l } = e, u = i1(), d = a1(), f = !!T1(!0), { filteredItems: p, hasItems: m } = o1(), h = u.useState("selectionMode"), g = u.useState("grid"), _ = u.useState("readOnly"), v = u.useState("listProps"), y = u.useState("virtualized"), b = u.useState("forceMounted"), x = h === "multiple", S = p.length === 0, C = L((e) => {
		u.set("positionerElement", e);
	}), w = L((e) => {
		u.set("listElement", e);
	}), T = i.useMemo(() => typeof c == "function" ? r ||= /*#__PURE__*/ n(F1, { children: c }) : c, [c]), E = { empty: S }, D = d.useState("floatingId"), O = Op("div", e, {
		state: E,
		ref: [
			t,
			w,
			f ? null : C
		],
		props: [
			v,
			{
				children: T,
				tabIndex: -1,
				id: D,
				role: g ? "grid" : "listbox",
				"aria-multiselectable": x ? "true" : void 0,
				"aria-readonly": !g && _ ? !0 : void 0,
				onKeyDown(e) {
					if (!(u.state.disabled || u.state.readOnly) && e.key === "Enter") {
						let t = u.state.activeIndex;
						if (t == null) return;
						tu(e), A1(u, t, e.nativeEvent);
					}
				}
			},
			l
		]
	});
	if (y) return O;
	let k = m && !b ? void 0 : u.context.labelsRef;
	return /*#__PURE__*/ n(XZ, {
		elementsRef: u.context.listRef,
		labelsRef: k,
		children: O
	});
}), L1 = /*#__PURE__*/ i.forwardRef(function(e, t) {
	let { render: n, className: r, style: i, ...a } = e;
	return Op("span", e, {
		ref: t,
		props: [{
			"aria-hidden": !0,
			children: "▼"
		}, a]
	});
}), R1 = /*#__PURE__*/ i.createContext(void 0), z1 = /*#__PURE__*/ i.createContext(!1);
function B1() {
	return i.useContext(z1);
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/combobox/item/ComboboxItem.mjs
function V1(e) {
	let { componentProps: t, forwardedRef: r, virtualized: a, indexFromFilter: o } = e, { render: s, className: c, style: l, value: u = null, index: d, disabled: f = !1, nativeButton: p = !1, ...m } = t, h = i.useRef(null), g = IZ({
		guess: !0,
		index: d,
		textRef: h
	}), _ = i1(), v = B1(), y = c1(), { props: b, id: x, selectionMode: S, disabled: C, readOnly: w, isItemEqualToValue: T } = _.useState("itemRoot"), D = C || f, O = S !== "none", k = d ?? o ?? g.index, ee = k !== -1, A = _.useState("isActive", k), j = _.useState("isSelected", u), M = i.useRef(null), te = x != null && ee ? `${x}-${k}` : void 0, N = j && O;
	I(() => {
		if (!ee || !a && d == null) return;
		let e = _.context.listRef.current;
		return e[k] = M.current, () => {
			delete e[k];
		};
	}, [
		ee,
		a,
		k,
		d,
		_
	]), I(() => {
		if (!ee || y) return;
		let e = _.context.valuesRef.current;
		return e[k] = u, () => {
			delete e[k];
		};
	}, [
		ee,
		y,
		k,
		u,
		_
	]), I(() => {
		if (!ee || y) return;
		let e = _.state.selectedValue, t = _.state.selectedIndex;
		_.state.selectionMode === "multiple" && Array.isArray(e) ? t = o$(k, u, _.context.valuesRef.current, e, T, t) : e$(u, e, T) && (t = k), _.set("selectedIndex", t);
	}, [
		ee,
		y,
		_,
		k,
		u,
		T
	]);
	let { getButtonProps: P, buttonRef: ne } = jZ({
		disabled: D,
		focusableWhenDisabled: !0,
		native: p,
		composite: !0
	}), re = {
		disabled: D,
		selected: N,
		highlighted: A
	};
	function ie(e) {
		function t() {
			_.context.handleSelection(e, u);
		}
		_.state.submitOnItemClick ? (E.flushSync(t), _.context.requestSubmit()) : t();
	}
	let ae = {
		id: te,
		role: v ? "gridcell" : "option",
		"aria-selected": O ? N : void 0,
		tabIndex: void 0,
		onPointerDownCapture(e) {
			e.isPrimary && (_.context.pointerDownItemRef.current = e.currentTarget), e.preventDefault();
		},
		onMouseDown(e) {
			e.preventDefault();
		},
		onClick(e) {
			D || w || ie(e.nativeEvent);
		},
		onMouseUp(e) {
			let t = _.context.pointerDownItemRef.current === e.currentTarget;
			_.context.pointerDownItemRef.current = null, !(D || w || e.button !== 0 || t || !A) && ie(e.nativeEvent);
		}
	}, oe = Op("div", t, {
		ref: [
			ne,
			r,
			g.ref,
			M
		],
		state: re,
		props: [
			b,
			ae,
			m,
			P
		]
	}), F = i.useMemo(() => ({
		selected: N,
		textRef: h
	}), [N, h]);
	return /*#__PURE__*/ n(R1.Provider, {
		value: F,
		children: oe
	});
}
function H1(e) {
	let { componentProps: t, forwardedRef: r } = e, i = i1().useState("isItemEqualToValue"), { flatFilteredValues: a } = o1(), o = r$(a, t.value ?? null, i);
	return /*#__PURE__*/ n(V1, {
		componentProps: t,
		forwardedRef: r,
		virtualized: !0,
		indexFromFilter: o
	});
}
var U1 = /*#__PURE__*/ i.memo(/*#__PURE__*/ i.forwardRef(function(e, t) {
	let r = i1().useState("virtualized");
	return r && e.index == null ? /*#__PURE__*/ n(H1, {
		componentProps: e,
		forwardedRef: t
	}) : /*#__PURE__*/ n(V1, {
		componentProps: e,
		forwardedRef: t,
		virtualized: r,
		indexFromFilter: void 0
	});
})), W1 = /*#__PURE__*/ i.forwardRef(function(e, t) {
	let { render: n, className: r, style: i, children: a, ...o } = e, { filteredItems: s } = o1(), c = i1(), l = EQ(), u = s.length === 0 ? a : null;
	return Op("div", e, {
		ref: [
			t,
			c.context.emptyRef,
			l
		],
		props: [{
			children: u,
			role: "status",
			"aria-live": "polite",
			"aria-atomic": !0
		}, o]
	});
}), G1 = {
	...Ku,
	...rd
}, K1 = /*#__PURE__*/ i.forwardRef(function(e, t) {
	let { render: n, className: r, disabled: i = !1, nativeButton: a = !0, keepMounted: o = !1, style: s, ...c } = e, { disabled: l } = RQ(), u = i1(), d = u.useState("selectionMode"), f = u.useState("disabled"), p = u.useState("readOnly"), m = u.useState("open"), h = u.useState("selectedValue"), g = u.useState("hasSelectionChips"), _ = s1(), v = !1;
	v = d === "none" ? _ !== "" : d === "single" ? h != null : g;
	let y = l || f || i, { buttonRef: b, getButtonProps: x } = jZ({
		native: a,
		disabled: y
	}), { mounted: S, transitionStatus: C, setMounted: w } = tm(v), T = {
		disabled: y,
		visible: v,
		open: m,
		transitionStatus: C
	};
	om({
		open: v,
		ref: u.context.clearRef,
		onComplete() {
			v || w(!1);
		}
	});
	let E = Op("button", e, {
		state: T,
		ref: [
			t,
			b,
			u.context.clearRef
		],
		props: [
			{
				tabIndex: -1,
				children: "x",
				onMouseDown(e) {
					e.preventDefault();
				},
				onClick(e) {
					if (y || p) return;
					let t = sQ(e);
					u.context.setInputValue("", xd(Ad, e.nativeEvent)), d === "none" ? u.context.setIndices({
						activeIndex: null,
						type: t,
						event: e.nativeEvent
					}) : (u.context.setSelectedValue(Array.isArray(h) ? [] : null, xd(Ad, e.nativeEvent)), u.context.setIndices({
						activeIndex: null,
						selectedIndex: null,
						type: t,
						event: e.nativeEvent
					})), u.context.inputRef.current?.focus();
				}
			},
			c,
			x
		],
		stateAttributesMapping: G1
	});
	return o || S ? E : null;
}), q1 = /*#__PURE__*/ i.createContext(void 0);
function J1() {
	let e = i.useContext(q1);
	if (e === void 0) throw Error(Fl(53));
	return e;
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/scroll-area/utils/getOffset.mjs
function Y1(e, t, n) {
	if (!e) return 0;
	let r = getComputedStyle(e), i = `${t}${n === "x" ? "Inline" : "Block"}`, a = parseFloat(r[`${i}Start`]);
	return n === "x" && t === "margin" ? a * 2 : a + parseFloat(r[`${i}End`]);
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/scroll-area/root/ScrollAreaRootDataAttributes.mjs
var X1 = "data-has-overflow-x", Z1 = "data-has-overflow-y", Q1 = "data-overflow-x-start", $1 = "data-overflow-x-end", e0 = "data-overflow-y-start", t0 = "data-overflow-y-end", n0 = (e) => (t) => t ? { [e]: "" } : null, r0 = {
	hasOverflowX: n0(X1),
	hasOverflowY: n0(Z1),
	overflowXStart: n0(Q1),
	overflowXEnd: n0($1),
	overflowYStart: n0(e0),
	overflowYEnd: n0(t0),
	cornerHidden: () => null
}, i0 = "--scroll-area-corner-height", a0 = "--scroll-area-corner-width", o0 = "data-orientation", s0 = {
	x: 0,
	y: 0
}, c0 = {
	width: 0,
	height: 0
}, l0 = {
	xStart: !1,
	xEnd: !1,
	yStart: !1,
	yEnd: !1
}, u0 = {
	x: !0,
	y: !0,
	corner: !0
}, d0 = /*#__PURE__*/ i.forwardRef(function(e, t) {
	let { render: n, className: a, overflowEdgeThreshold: o, style: s, ...c } = e, { xStart: l, xEnd: u, yStart: d, yEnd: f } = f0(o), p = xg(), m = Vl(), h = Vl(), { nonce: g, disableStyleElements: _ } = h$(), [v, y] = i.useState(!1), [b, x] = i.useState(!1), [S, C] = i.useState(!1), [w, T] = i.useState(!1), [E, D] = i.useState(!1), [O, k] = i.useState(c0), [ee, A] = i.useState(c0), [j, M] = i.useState(l0), [te, N] = i.useState(u0), P = i.useRef(null), ne = i.useRef(null), re = i.useRef(null), ie = i.useRef(null), ae = i.useRef(null), oe = i.useRef(null), F = i.useRef(null), se = i.useRef(null), ce = i.useRef(0), le = i.useRef(0), ue = i.useRef(0), de = i.useRef(0), fe = i.useRef("vertical"), pe = i.useRef(s0), me = i.useRef(null);
	function he(e) {
		let t = e ? C : x, n = e ? m : h;
		t(!0), n.start(500, () => {
			t(!1);
		});
	}
	let ge = L((e) => {
		let t = e.x - pe.current.x, n = e.y - pe.current.y;
		pe.current = e, n !== 0 && he(!0), t !== 0 && he(!1);
	}), _e = L(() => {
		let e = ne.current;
		e && me.current === null && (me.current = e.style.scrollSnapType, e.style.scrollSnapType = "none");
	}), ve = L((e) => {
		if (e.button !== 0 || se.current !== null && (fe.current === "vertical" ? ae.current : oe.current)?.hasPointerCapture(se.current)) return;
		se.current = e.pointerId, ce.current = e.clientY, le.current = e.clientX, fe.current = e.currentTarget.getAttribute(o0);
		let t = ne.current;
		t && (ue.current = t.scrollTop, de.current = t.scrollLeft, _e()), (fe.current === "vertical" ? ae.current : oe.current)?.setPointerCapture(e.pointerId);
	}), ye = L((e) => {
		if (e.pointerId !== se.current) return;
		se.current = null, (fe.current === "vertical" ? C : x)(!1), me.current !== null && (ne.current && (ne.current.style.scrollSnapType = me.current), me.current = null);
		let t = fe.current === "vertical" ? ae.current : oe.current;
		t?.hasPointerCapture(e.pointerId) && t.releasePointerCapture(e.pointerId);
	}), be = L((e) => {
		if (e.pointerId !== se.current) return;
		if (e.buttons % 2 == 0) {
			ye(e);
			return;
		}
		let t = ne.current;
		if (!t) return;
		let n = fe.current === "vertical", r = n ? ae.current : oe.current, i = n ? re.current : ie.current;
		if (!r || !i) return;
		let a = n ? "y" : "x", o = Y1(i, "padding", a), s = Y1(r, "margin", a), c = n ? r.offsetHeight : r.offsetWidth, l = (n ? i.offsetHeight : i.offsetWidth) - c - o - s, u = n ? e.clientY - ce.current : e.clientX - le.current, d = l <= 0 ? 0 : u / l, f = n ? t.scrollHeight : t.scrollWidth, p = n ? t.clientHeight : t.clientWidth, m = (n ? ue.current : de.current) + d * (f - p);
		n ? t.scrollTop = m : t.scrollLeft = m, e.preventDefault(), he(n);
	});
	function xe(e) {
		T(e.pointerType === "touch");
	}
	function Se(e) {
		if (xe(e), e.pointerType !== "touch") {
			let t = Nu(P.current, e.target);
			y(t);
		}
	}
	let Ce = i.useMemo(() => ({
		scrolling: b || S,
		hasOverflowX: !te.x,
		hasOverflowY: !te.y,
		overflowXStart: j.xStart,
		overflowXEnd: j.xEnd,
		overflowYStart: j.yStart,
		overflowYEnd: j.yEnd,
		cornerHidden: te.corner
	}), [
		b,
		S,
		te.x,
		te.y,
		te.corner,
		j
	]), we = {
		role: "presentation",
		onPointerEnter: Se,
		onPointerMove: Se,
		onPointerDown: xe,
		onPointerLeave() {
			y(!1);
		},
		style: {
			position: "relative",
			[i0]: `${O.height}px`,
			[a0]: `${O.width}px`
		}
	}, Te = Op("div", e, {
		state: Ce,
		ref: [t, P],
		props: [we, c],
		stateAttributesMapping: r0
	}), Ee = i.useMemo(() => ({
		handlePointerDown: ve,
		handlePointerMove: be,
		handlePointerUp: ye,
		handleScroll: ge,
		disableViewportSnap: _e,
		cornerSize: O,
		setCornerSize: k,
		thumbSize: ee,
		setThumbSize: A,
		hasMeasuredScrollbar: E,
		setHasMeasuredScrollbar: D,
		touchModality: w,
		cornerRef: F,
		scrollingX: b,
		scrollingY: S,
		hovering: v,
		setHovering: y,
		viewportRef: ne,
		scrollbarYRef: re,
		scrollbarXRef: ie,
		thumbYRef: ae,
		thumbXRef: oe,
		rootId: p,
		hiddenState: te,
		setHiddenState: N,
		overflowEdges: j,
		setOverflowEdges: M,
		viewportState: Ce,
		overflowEdgeThreshold: {
			xStart: l,
			xEnd: u,
			yStart: d,
			yEnd: f
		}
	}), [
		ve,
		be,
		ye,
		ge,
		_e,
		O,
		ee,
		E,
		w,
		b,
		S,
		v,
		p,
		te,
		j,
		Ce,
		l,
		u,
		d,
		f
	]);
	return /*#__PURE__*/ r(q1.Provider, {
		value: Ee,
		children: [!_ && f$.getElement(g), Te]
	});
});
function f0(e) {
	let t = typeof e == "number" ? {
		xStart: e,
		xEnd: e,
		yStart: e,
		yEnd: e
	} : e;
	return {
		xStart: Math.max(0, t?.xStart || 0),
		xEnd: Math.max(0, t?.xEnd || 0),
		yStart: Math.max(0, t?.yStart || 0),
		yEnd: Math.max(0, t?.yEnd || 0)
	};
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/scroll-area/viewport/ScrollAreaViewportContext.mjs
var p0 = /*#__PURE__*/ i.createContext(void 0);
function m0() {
	let e = i.useContext(p0);
	if (e === void 0) throw Error(Fl(55));
	return e;
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/scroll-area/viewport/ScrollAreaViewportCssVars.mjs
var h0 = "--scroll-area-overflow-x-start", g0 = "--scroll-area-overflow-x-end", _0 = "--scroll-area-overflow-y-start", v0 = "--scroll-area-overflow-y-end", y0 = "--scroll-area-thumb-height", b0 = "--scroll-area-thumb-width", x0 = [
	h0,
	g0,
	_0,
	v0
], S0 = !1;
function C0() {
	S0 || Ql || (typeof CSS < "u" && "registerProperty" in CSS && x0.forEach((e) => {
		try {
			CSS.registerProperty({
				name: e,
				syntax: "<length>",
				inherits: !1,
				initialValue: "0px"
			});
		} catch {}
	}), S0 = !0);
}
var w0 = /*#__PURE__*/ i.forwardRef(function(e, t) {
	let { render: r, className: a, style: o, ...s } = e, { viewportRef: c, scrollbarYRef: l, scrollbarXRef: u, thumbYRef: d, thumbXRef: f, cornerRef: p, cornerSize: m, setCornerSize: h, setThumbSize: g, rootId: _, setHiddenState: v, hiddenState: y, setHasMeasuredScrollbar: b, handleScroll: x, touchModality: S, setHovering: C, setOverflowEdges: w, overflowEdgeThreshold: T, viewportState: E } = J1(), D = Fg(), O = i.useRef(!0), k = i.useRef([
		NaN,
		NaN,
		NaN,
		NaN
	]), ee = Vl(), A = Vl(), j = L(() => {
		let e = c.current, t = l.current, n = u.current, r = d.current, i = f.current, a = p.current;
		if (!e) return;
		let o = e.scrollHeight, s = e.scrollWidth, _ = e.clientHeight, y = e.clientWidth, x = e.scrollTop, S = e.scrollLeft, C = k.current, E = Number.isNaN(C[0]);
		if (C[0] = _, C[1] = o, C[2] = y, C[3] = s, E && b(!0), o === 0 || s === 0) return;
		let O = T0(e), ee = O.y, A = O.x, j = y / s, M = _ / o, te = Math.max(0, s - y), N = Math.max(0, o - _), P = 0, ne = 0;
		A || (P = l$(D === "rtl" ? -S : S, te), ne = te - P);
		let re = ee ? 0 : l$(x, N), ie = ee ? 0 : N - re, ae = A ? 0 : y, oe = ee ? 0 : _, F = 0, se = 0;
		!A && !ee && (F = t?.offsetWidth || 0, se = n?.offsetHeight || 0);
		let ce = m.width === 0 && m.height === 0, le = ce ? F : 0, ue = ce ? se : 0, de = Y1(n, "padding", "x"), fe = Y1(t, "padding", "y"), pe = Y1(i, "margin", "x"), me = Y1(r, "margin", "y"), he = ae - de - pe, ge = oe - fe - me, _e = n ? Math.min(n.offsetWidth - le, he) : he, ve = t ? Math.min(t.offsetHeight - ue, ge) : ge, ye = Math.max(16, _e * j), be = Math.max(16, ve * M);
		if (g((e) => E0(e, {
			width: ye,
			height: be
		})), t && r) {
			let e = D0(r, y0, x, N, o, be, t.offsetHeight - be - fe - me);
			r.style.transform = `translate3d(0,${e}px,0)`;
		}
		if (n && i) {
			let e = n.offsetWidth - ye - de - pe, t = D0(i, b0, D === "rtl" ? -S : S, te, s, ye, e);
			i.style.transform = `translate3d(${D === "rtl" ? -t : t}px,0,0)`;
		}
		let xe = [
			P,
			ne,
			re,
			ie
		];
		x0.forEach((t, n) => {
			e.style.setProperty(t, `${xe[n]}px`);
		}), a && h((e) => E0(e, {
			width: F,
			height: se
		})), v((e) => E0(e, O));
		let Se = {
			xStart: !A && P > T.xStart,
			xEnd: !A && ne > T.xEnd,
			yStart: !ee && re > T.yStart,
			yEnd: !ee && ie > T.yEnd
		};
		w((e) => E0(e, Se));
	});
	I(() => {
		C0();
	}, []), I(() => {
		queueMicrotask(j);
	}, [
		j,
		y,
		D,
		T.xStart,
		T.xEnd,
		T.yStart,
		T.yEnd
	]), I(() => {
		c.current?.matches(":hover") && C(!0);
	}, [c, C]), I(() => {
		let e = c.current;
		if (typeof ResizeObserver > "u" || !e) return;
		let t = !1, n = new ResizeObserver(() => {
			if (!t) {
				t = !0;
				let n = k.current;
				if (n[0] === e.clientHeight && n[1] === e.scrollHeight && n[2] === e.clientWidth && n[3] === e.scrollWidth) return;
			}
			j();
		});
		return n.observe(e), A.start(0, () => {
			let t = nm(e, { subtree: !0 });
			t.length !== 0 && Promise.allSettled(t.map((e) => e.finished.then(jl))).then(j).catch(() => {});
		}), () => {
			n.disconnect(), A.clear();
		};
	}, [
		j,
		c,
		A
	]);
	function M() {
		O.current = !1;
	}
	let te = {
		..._ && { "data-id": `${_}-viewport` },
		tabIndex: y.x && y.y ? -1 : 0,
		className: f$.className,
		style: { overflow: "scroll" },
		onScroll() {
			c.current && (j(), (S || !O.current) && x({
				x: c.current.scrollLeft,
				y: c.current.scrollTop
			}), ee.start(100, () => {
				O.current = !0;
			}));
		},
		onWheel: M,
		onPointerMove: M,
		onPointerEnter: M,
		onKeyDown: M
	}, N = Op("div", e, {
		ref: [t, c],
		state: E,
		props: [te, s],
		stateAttributesMapping: r0
	}), P = i.useMemo(() => ({ computeThumbPosition: j }), [j]);
	return /*#__PURE__*/ n(p0.Provider, {
		value: P,
		children: N
	});
});
function T0(e) {
	let t = e.clientHeight >= e.scrollHeight, n = e.clientWidth >= e.scrollWidth;
	return {
		y: t,
		x: n,
		corner: t || n
	};
}
function E0(e, t) {
	for (let n in t) if (e[n] !== t[n]) return t;
	return e;
}
function D0(e, t, n, r, i, a, o) {
	let s = c$(n, 0, r), c = n - s, l = Math.max(16, a * i / (i + Math.abs(c)));
	return e.style.setProperty(t, c ? `${l}px` : ""), (r ? s / r * o : 0) + (c > 0 ? a - l : 0);
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/scroll-area/scrollbar/ScrollAreaScrollbarContext.mjs
var O0 = /*#__PURE__*/ i.createContext(void 0);
function k0() {
	let e = i.useContext(O0);
	if (e === void 0) throw Error(Fl(54));
	return e;
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/scroll-area/scrollbar/ScrollAreaScrollbar.mjs
var A0 = /*#__PURE__*/ i.forwardRef(function(e, t) {
	let { render: r, className: a, orientation: o = "vertical", keepMounted: s = !1, style: c, ...l } = e, { hovering: u, scrollingX: d, scrollingY: f, hiddenState: p, scrollbarYRef: m, scrollbarXRef: h, viewportRef: g, thumbYRef: _, thumbXRef: v, handlePointerDown: y, handlePointerUp: b, handleScroll: x, disableViewportSnap: S, rootId: C, thumbSize: w, hasMeasuredScrollbar: T, viewportState: E } = J1(), D = o === "vertical", O = {
		...E,
		hovering: u,
		scrolling: D ? f : d,
		orientation: o
	}, k = Fg(), ee = !T && !s, A = D ? p.y : p.x, j = s || !A;
	i.useEffect(() => {
		if (!j) return;
		let e = g.current, t = D ? m.current : h.current;
		if (!t) return;
		function n(t) {
			if (!e || t.ctrlKey) return;
			let n = !D, r = n ? "scrollLeft" : "scrollTop", i = n ? t.deltaX : t.deltaY;
			if (i === 0) return;
			let a = n ? e.scrollWidth - e.clientWidth : e.scrollHeight - e.clientHeight, o = n && k === "rtl" ? -a : 0, s = n && k === "rtl" ? 0 : a, c = e[r];
			c <= o && i < 0 || c >= s && i > 0 || (t.preventDefault(), e[r] = Math.min(s, Math.max(o, c + i)), x({
				x: e.scrollLeft,
				y: e.scrollTop
			}));
		}
		return Gd(t, "wheel", n, { passive: !1 });
	}, [
		k,
		x,
		D,
		h,
		m,
		j,
		g
	]);
	let M = {
		...C && { "data-id": `${C}-scrollbar` },
		"aria-hidden": !0,
		onPointerDown(e) {
			if (e.button !== 0) return;
			let t = Fu(e.nativeEvent), n = D ? _.current : v.current;
			if (n && Nu(n, t)) return;
			let r = g.current;
			if (!r) return;
			let i = D ? m.current : h.current;
			if (!n || !i) return;
			let a = D ? "y" : "x", o = Y1(n, "margin", a), s = Y1(i, "padding", a), c = D ? n.offsetHeight : n.offsetWidth, l = i.getBoundingClientRect(), u = D ? e.clientY - l.top - c / 2 - s + o / 2 : e.clientX - l.left - c / 2 - s + o / 2, d = D ? r.scrollHeight : r.scrollWidth, f = D ? r.clientHeight : r.clientWidth, p = (D ? i.offsetHeight : i.offsetWidth) - c - s - o;
			if (p <= 0) return;
			let b = u / p, C = d - f;
			S(), D ? r.scrollTop = b * C : r.scrollLeft = k === "rtl" ? -(1 - b) * C : b * C, x({
				x: r.scrollLeft,
				y: r.scrollTop
			}), y(e);
		},
		onMouseDown(e) {
			e.preventDefault();
		},
		onPointerUp: b,
		onPointerCancel: b,
		style: {
			position: "absolute",
			touchAction: "none",
			WebkitUserSelect: "none",
			userSelect: "none",
			visibility: ee ? "hidden" : void 0,
			...D ? {
				top: 0,
				bottom: `var(${i0})`,
				insetInlineEnd: 0,
				[y0]: `${w.height}px`
			} : {
				insetInlineStart: 0,
				insetInlineEnd: `var(${a0})`,
				bottom: 0,
				[b0]: `${w.width}px`
			}
		}
	}, te = Op("div", e, {
		ref: [t, D ? m : h],
		state: O,
		props: [M, l],
		stateAttributesMapping: r0
	});
	return j ? /*#__PURE__*/ n(O0.Provider, {
		value: o,
		children: te
	}) : null;
}), j0 = /*#__PURE__*/ i.forwardRef(function(e, t) {
	let { render: n, className: r, style: a, ...o } = e, { computeThumbPosition: s } = m0(), { hasMeasuredScrollbar: c, viewportState: l } = J1(), u = i.useRef(null), d = i.useRef(c);
	return I(() => {
		if (typeof ResizeObserver > "u") return;
		let e = !1, t = new ResizeObserver(() => {
			!e && (e = !0, !d.current) || s();
		});
		return u.current && t.observe(u.current), () => {
			t.disconnect();
		};
	}, [s]), Op("div", e, {
		ref: [t, u],
		state: l,
		stateAttributesMapping: r0,
		props: [{
			role: "presentation",
			style: { minWidth: "fit-content" }
		}, o]
	});
}), M0 = /*#__PURE__*/ i.forwardRef(function(e, t) {
	let { render: n, className: r, style: i, ...a } = e, { thumbYRef: o, thumbXRef: s, handlePointerDown: c, handlePointerMove: l, handlePointerUp: u, scrollingX: d, scrollingY: f, hasMeasuredScrollbar: p } = J1(), m = k0(), h = m === "vertical";
	return Op("div", e, {
		ref: [t, h ? o : s],
		state: {
			scrolling: h ? f : d,
			orientation: m
		},
		props: [{
			onPointerDown: c,
			onPointerMove: l,
			onPointerUp: u,
			onPointerCancel: u,
			style: {
				visibility: p ? void 0 : "hidden",
				...h ? { height: "var(--scroll-area-thumb-height)" } : { width: "var(--scroll-area-thumb-width)" }
			}
		}, a]
	});
}), N0 = /*#__PURE__*/ i.forwardRef(function(e, t) {
	let { render: n, className: r, style: i, ...a } = e, { cornerRef: o, cornerSize: s, hiddenState: c } = J1(), l = Op("div", e, {
		ref: [t, o],
		props: [{
			"aria-hidden": !0,
			style: {
				position: "absolute",
				bottom: 0,
				insetInlineEnd: 0,
				width: s.width,
				height: s.height
			}
		}, a]
	});
	return c.corner ? null : l;
});
// ../../apps/web/src/components/ui/scroll-area.tsx
function P0(i) {
	let a = e(38), o, s, c, l, u, d, f, p, m, h, g;
	a[0] === i ? (o = a[1], s = a[2], c = a[3], l = a[4], u = a[5], d = a[6], f = a[7], p = a[8], m = a[9], h = a[10], g = a[11]) : ({className: s, children: o, scrollFade: l, scrollFadePadding: u, scrollbarGutter: d, hideScrollbars: f, chainVerticalScroll: p, observeContent: m, radius: h, viewportTabIndex: g, ...c} = i, a[0] = i, a[1] = o, a[2] = s, a[3] = c, a[4] = l, a[5] = u, a[6] = d, a[7] = f, a[8] = p, a[9] = m, a[10] = h, a[11] = g);
	let _ = l !== void 0 && l, v = u === void 0 || u, y = d !== void 0 && d, b = f !== void 0 && f, x = p !== void 0 && p, S = m !== void 0 && m, C = (h === void 0 ? "inherit" : h) === "none" ? "rounded-none" : "rounded-[inherit]", w;
	a[12] !== s || a[13] !== C ? (w = D$("relative size-full min-h-0 overflow-hidden", C, s), a[12] = s, a[13] = C, a[14] = w) : w = a[14];
	let T;
	a[15] === g ? T = a[16] : (T = g === void 0 ? {} : { tabIndex: g }, a[15] = g, a[16] = T);
	let E = x && "overscroll-y-auto", D = _ && "mask-t-from-[calc(100%-min(var(--fade-size),var(--scroll-area-overflow-y-start)))] mask-b-from-[calc(100%-min(var(--fade-size),var(--scroll-area-overflow-y-end)))] mask-l-from-[calc(100%-min(var(--fade-size),var(--scroll-area-overflow-x-start)))] mask-r-from-[calc(100%-min(var(--fade-size),var(--scroll-area-overflow-x-end)))] focus-visible:mask-none [--fade-size:1.5rem]", O = _ && v && "scroll-p-[var(--fade-size)]", k = _ && !v && "has-focus-visible:mask-none", ee = y && "scrollbar-gutter-stable", A = b && "[-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden", j;
	a[17] !== E || a[18] !== D || a[19] !== O || a[20] !== k || a[21] !== ee || a[22] !== A ? (j = D$("h-full max-h-[inherit] overflow-auto overscroll-contain rounded-[inherit] outline-none transition-shadow focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background data-has-overflow-x:overscroll-x-contain", E, D, O, k, ee, A), a[17] = E, a[18] = D, a[19] = O, a[20] = k, a[21] = ee, a[22] = A, a[23] = j) : j = a[23];
	let M;
	a[24] !== o || a[25] !== S ? (M = S ? /* @__PURE__ */ n(j0, {
		style: { minWidth: 0 },
		children: o
	}) : o, a[24] = o, a[25] = S, a[26] = M) : M = a[26];
	let te;
	a[27] !== T || a[28] !== j || a[29] !== M ? (te = /* @__PURE__ */ n(w0, {
		...T,
		className: j,
		"data-slot": "scroll-area-viewport",
		children: M
	}), a[27] = T, a[28] = j, a[29] = M, a[30] = te) : te = a[30];
	let N;
	a[31] === b ? N = a[32] : (N = !b && /* @__PURE__ */ r(t, { children: [
		/* @__PURE__ */ n(F0, { orientation: "vertical" }),
		/* @__PURE__ */ n(F0, { orientation: "horizontal" }),
		/* @__PURE__ */ n(N0, { "data-slot": "scroll-area-corner" })
	] }), a[31] = b, a[32] = N);
	let P;
	return a[33] !== c || a[34] !== te || a[35] !== N || a[36] !== w ? (P = /* @__PURE__ */ r(d0, {
		className: w,
		...c,
		children: [te, N]
	}), a[33] = c, a[34] = te, a[35] = N, a[36] = w, a[37] = P) : P = a[37], P;
}
function F0(t) {
	let r = e(11), i, a, o;
	r[0] === t ? (i = r[1], a = r[2], o = r[3]) : ({className: i, orientation: o, ...a} = t, r[0] = t, r[1] = i, r[2] = a, r[3] = o);
	let s = o === void 0 ? "vertical" : o, c;
	r[4] === i ? c = r[5] : (c = D$("flex opacity-0 transition-opacity delay-300 data-[orientation=horizontal]:mx-1 data-[orientation=horizontal]:mb-px data-[orientation=horizontal]:h-1.5 data-[orientation=vertical]:my-1 data-[orientation=vertical]:mr-px data-[orientation=vertical]:w-1.5 data-[orientation=horizontal]:flex-col data-hovering:opacity-100 data-scrolling:opacity-100 data-hovering:delay-0 data-scrolling:delay-0 data-hovering:duration-100 data-scrolling:duration-100", i), r[4] = i, r[5] = c);
	let l;
	r[6] === Symbol.for("react.memo_cache_sentinel") ? (l = /* @__PURE__ */ n(M0, {
		className: "relative flex-1 rounded-full bg-[var(--app-scrollbar-thumb)] transition-colors hover:bg-[var(--app-scrollbar-thumb-hover)]",
		"data-slot": "scroll-area-thumb"
	}), r[6] = l) : l = r[6];
	let u;
	return r[7] !== s || r[8] !== a || r[9] !== c ? (u = /* @__PURE__ */ n(A0, {
		className: c,
		"data-slot": "scroll-area-scrollbar",
		orientation: s,
		...a,
		children: l
	}), r[7] = s, r[8] = a, r[9] = c, r[10] = u) : u = r[10], u;
}
// ../../apps/web/src/components/ui/combobox.tsx
var I0 = i.createContext({
	chipsRef: null,
	multiple: !1
});
function L0(t) {
	let r = e(7), a = i.useRef(null), o = !!t.multiple, s;
	r[0] === o ? s = r[1] : (s = {
		chipsRef: a,
		multiple: o
	}, r[0] = o, r[1] = s);
	let c = s, l;
	r[2] === t ? l = r[3] : (l = /* @__PURE__ */ n(v1, { ...t }), r[2] = t, r[3] = l);
	let u;
	return r[4] !== l || r[5] !== c ? (u = /* @__PURE__ */ n(I0, {
		value: c,
		children: l
	}), r[4] = l, r[5] = c, r[6] = u) : u = r[6], u;
}
function R0(t) {
	let i = e(35), a, o, s, c, l, u, d;
	i[0] === t ? (a = i[1], o = i[2], s = i[3], c = i[4], l = i[5], u = i[6], d = i[7]) : ({className: a, showTrigger: l, showClear: u, startAddon: c, size: s, unstyled: d, ...o} = t, i[0] = t, i[1] = a, i[2] = o, i[3] = s, i[4] = c, i[5] = l, i[6] = u, i[7] = d);
	let f = l === void 0 || l, p = u !== void 0 && u, m = d !== void 0 && d, h = s ?? "default", g;
	i[8] === c ? g = i[9] : (g = c && /* @__PURE__ */ n("div", {
		"aria-hidden": "true",
		className: "[&_svg]:-mx-0.5 pointer-events-none absolute inset-y-0 start-px z-10 flex items-center ps-[calc(--spacing(3)-1px)] opacity-80 has-[+[data-size=sm]]:ps-[calc(--spacing(2.5)-1px)] [&_svg:not([class*='size-'])]:size-4.5 sm:[&_svg:not([class*='size-'])]:size-4",
		"data-slot": "combobox-start-addon",
		children: c
	}), i[8] = c, i[9] = g);
	let _ = c && "data-[size=sm]:*:data-[slot=combobox-input]:ps-[calc(--spacing(7.5)-1px)] *:data-[slot=combobox-input]:ps-[calc(--spacing(8.5)-1px)] sm:data-[size=sm]:*:data-[slot=combobox-input]:ps-[calc(--spacing(7)-1px)] sm:*:data-[slot=combobox-input]:ps-[calc(--spacing(8)-1px)]", v = h === "sm" ? "has-[+[data-slot=combobox-trigger],+[data-slot=combobox-clear]]:*:data-[slot=combobox-input]:pe-6.5" : "has-[+[data-slot=combobox-trigger],+[data-slot=combobox-clear]]:*:data-[slot=combobox-input]:pe-7", y;
	i[10] !== a || i[11] !== _ || i[12] !== v ? (y = D$(_, v, a), i[10] = a, i[11] = _, i[12] = v, i[13] = y) : y = i[13];
	let b = m && "rounded-none bg-transparent text-sm", x;
	i[14] === b ? x = i[15] : (x = D$("has-disabled:opacity-100", b), i[14] = b, i[15] = x);
	let S;
	i[16] !== h || i[17] !== x || i[18] !== m ? (S = /* @__PURE__ */ n(JQ, {
		className: x,
		nativeInput: !0,
		size: h,
		unstyled: m
	}), i[16] = h, i[17] = x, i[18] = m, i[19] = S) : S = i[19];
	let C;
	i[20] !== o || i[21] !== S || i[22] !== y ? (C = /* @__PURE__ */ n(j1, {
		className: y,
		"data-slot": "combobox-input",
		render: S,
		...o
	}), i[20] = o, i[21] = S, i[22] = y, i[23] = C) : C = i[23];
	let w;
	i[24] !== f || i[25] !== h ? (w = f && /* @__PURE__ */ n(B0, {
		className: D$("-translate-y-1/2 absolute top-1/2 inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-md border border-transparent opacity-80 outline-none transition-opacity pointer-coarse:after:absolute pointer-coarse:after:min-h-11 pointer-coarse:after:min-w-11 hover:opacity-100 has-[+[data-slot=combobox-clear]]:hidden sm:size-7 [&_svg:not([class*='size-'])]:size-4.5 sm:[&_svg:not([class*='size-'])]:size-4 [&_svg]:pointer-events-none [&_svg]:shrink-0", h === "sm" ? "end-0" : "end-0.5"),
		children: /* @__PURE__ */ n(L1, {
			"data-slot": "combobox-icon",
			children: /* @__PURE__ */ n(_l, {})
		})
	}), i[24] = f, i[25] = h, i[26] = w) : w = i[26];
	let T;
	i[27] !== p || i[28] !== h ? (T = p && /* @__PURE__ */ n(W0, {
		className: D$("-translate-y-1/2 absolute top-1/2 inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-md border border-transparent opacity-80 outline-none transition-opacity pointer-coarse:after:absolute pointer-coarse:after:min-h-11 pointer-coarse:after:min-w-11 hover:opacity-100 has-[+[data-slot=combobox-clear]]:hidden sm:size-7 [&_svg:not([class*='size-'])]:size-4.5 sm:[&_svg:not([class*='size-'])]:size-4 [&_svg]:pointer-events-none [&_svg]:shrink-0", h === "sm" ? "end-0" : "end-0.5"),
		children: /* @__PURE__ */ n(bl, {})
	}), i[27] = p, i[28] = h, i[29] = T) : T = i[29];
	let E;
	return i[30] !== C || i[31] !== w || i[32] !== T || i[33] !== g ? (E = /* @__PURE__ */ r("div", {
		className: "relative not-has-[>*.w-full]:w-fit w-full text-foreground has-disabled:opacity-64",
		children: [
			g,
			C,
			w,
			T
		]
	}), i[30] = C, i[31] = w, i[32] = T, i[33] = g, i[34] = E) : E = i[34], E;
}
function z0(t) {
	let i = e(3), a;
	i[0] === Symbol.for("react.memo_cache_sentinel") ? (a = /* @__PURE__ */ n(vl, {
		"aria-hidden": "true",
		className: "pointer-events-none absolute top-1.5 left-0 size-4 shrink-0 text-muted-foreground/55"
	}), i[0] = a) : a = i[0];
	let o;
	return i[1] === t ? o = i[2] : (o = /* @__PURE__ */ n("label", {
		className: "block min-w-0 shrink-0 cursor-text px-3 pt-2.5",
		children: /* @__PURE__ */ r("div", {
			className: "relative -translate-y-px border-b border-border/70 pb-1.5 transition-colors focus-within:border-ring",
			children: [a, /* @__PURE__ */ n(R0, {
				...t,
				className: "flex w-full [&_input]:h-6.5 [&_input]:ps-5 [&_input]:font-sans [&_input]:leading-6.5",
				showTrigger: !1,
				size: "sm",
				unstyled: !0
			})]
		})
	}), i[1] = t, i[2] = o), o;
}
function B0(t) {
	let r = e(8), i, a, o;
	r[0] === t ? (i = r[1], a = r[2], o = r[3]) : ({className: a, children: i, ...o} = t, r[0] = t, r[1] = i, r[2] = a, r[3] = o);
	let s;
	return r[4] !== i || r[5] !== a || r[6] !== o ? (s = /* @__PURE__ */ n(M1, {
		className: a,
		"data-slot": "combobox-trigger",
		...o,
		children: i
	}), r[4] = i, r[5] = a, r[6] = o, r[7] = s) : s = r[7], s;
}
function V0(t) {
	let r = e(15), i, a, o, s, c;
	r[0] === t ? (i = r[1], a = r[2], o = r[3], s = r[4], c = r[5]) : ({className: a, children: i, hideIndicator: s, selectedFill: c, ...o} = t, r[0] = t, r[1] = i, r[2] = a, r[3] = o, r[4] = s, r[5] = c);
	let l = (c === void 0 || c) && "data-selected:bg-foreground/[0.06]", u;
	r[6] !== a || r[7] !== l ? (u = D$("flex min-h-8 in-data-[side=none]:min-w-[calc(var(--anchor-width)+1.25rem)] cursor-pointer items-center rounded-sm px-2 py-1 text-base outline-none not-data-disabled:hover:bg-foreground/[0.09] data-disabled:pointer-events-none data-disabled:cursor-not-allowed data-selected:text-foreground data-highlighted:bg-foreground/[0.09] data-highlighted:text-accent-foreground [&[data-highlighted][data-selected]]:bg-foreground/[0.09] [&[data-highlighted][data-selected]]:text-accent-foreground data-disabled:opacity-64 sm:min-h-7 sm:text-sm [&_svg:not([class*='size-'])]:size-4.5 sm:[&_svg:not([class*='size-'])]:size-4 [&_svg]:pointer-events-none [&_svg]:shrink-0", l, a), r[6] = a, r[7] = l, r[8] = u) : u = r[8];
	let d;
	r[9] === i ? d = r[10] : (d = /* @__PURE__ */ n("div", {
		className: "flex min-w-0 flex-1 items-center gap-2 [&_svg:not([class*='text-'])]:text-muted-foreground",
		"data-slot": "combobox-item-content",
		children: i
	}), r[9] = i, r[10] = d);
	let f;
	return r[11] !== o || r[12] !== u || r[13] !== d ? (f = /* @__PURE__ */ n(U1, {
		className: u,
		"data-slot": "combobox-item",
		...o,
		children: d
	}), r[11] = o, r[12] = u, r[13] = d, r[14] = f) : f = r[14], f;
}
function H0(t) {
	let r = e(8), i, a;
	r[0] === t ? (i = r[1], a = r[2]) : ({className: i, ...a} = t, r[0] = t, r[1] = i, r[2] = a);
	let o;
	r[3] === i ? o = r[4] : (o = D$("not-empty:p-2 text-center text-base text-muted-foreground sm:text-sm", i), r[3] = i, r[4] = o);
	let s;
	return r[5] !== a || r[6] !== o ? (s = /* @__PURE__ */ n(W1, {
		className: o,
		"data-slot": "combobox-empty",
		...a
	}), r[5] = a, r[6] = o, r[7] = s) : s = r[7], s;
}
function U0(t) {
	let r = e(8), i, a;
	r[0] === t ? (i = r[1], a = r[2]) : ({className: i, ...a} = t, r[0] = t, r[1] = i, r[2] = a);
	let o;
	r[3] === i ? o = r[4] : (o = D$("not-empty:scroll-py-1 not-empty:px-1 not-empty:py-1", i), r[3] = i, r[4] = o);
	let s;
	return r[5] !== a || r[6] !== o ? (s = /* @__PURE__ */ n(P0, {
		scrollbarGutter: !0,
		scrollFade: !0,
		children: /* @__PURE__ */ n(I1, {
			className: o,
			"data-slot": "combobox-list",
			...a
		})
	}), r[5] = a, r[6] = o, r[7] = s) : s = r[7], s;
}
function W0(t) {
	let r = e(6), i, a;
	r[0] === t ? (i = r[1], a = r[2]) : ({className: i, ...a} = t, r[0] = t, r[1] = i, r[2] = a);
	let o;
	return r[3] !== i || r[4] !== a ? (o = /* @__PURE__ */ n(K1, {
		className: i,
		"data-slot": "combobox-clear",
		...a
	}), r[3] = i, r[4] = a, r[5] = o) : o = r[5], o;
}
// ../../apps/web/src/components/ui/kbd.tsx
function G0(t) {
	let r = e(10), i, a, o;
	r[0] === t ? (i = r[1], a = r[2], o = r[3]) : ({className: i, variant: o, ...a} = t, r[0] = t, r[1] = i, r[2] = a, r[3] = o);
	let s = (o === void 0 ? "default" : o) === "outline" ? "border border-b-2 border-foreground/15 px-1.5" : "bg-foreground/[0.07]", c;
	r[4] !== i || r[5] !== s ? (c = D$("pointer-events-none inline-flex h-5 min-w-5 select-none items-center justify-center gap-1 rounded px-1 font-medium font-sans text-muted-foreground text-xs [&_svg:not([class*='size-'])]:size-3", s, i), r[4] = i, r[5] = s, r[6] = c) : c = r[6];
	let l;
	return r[7] !== a || r[8] !== c ? (l = /* @__PURE__ */ n("kbd", {
		className: c,
		"data-slot": "kbd",
		...a
	}), r[7] = a, r[8] = c, r[9] = l) : l = r[9], l;
}
// ../../apps/web/src/components/chat/modelPickerKeys.ts
var K0 = "model:";
function q0(e, t) {
	return `${K0}${e.length}:${e}${t}`;
}
function J0(e) {
	if (!e.startsWith(K0)) return null;
	let t = e.slice(6), n = t.indexOf(":");
	if (n === -1) return null;
	let r = t.slice(0, n);
	if (!/^\d+$/.test(r)) return null;
	let i = Number(r), a = t.slice(n + 1);
	return !Number.isSafeInteger(i) || i > a.length ? null : {
		instanceId: a.slice(0, i),
		slug: a.slice(i)
	};
}
// ../../apps/web/src/components/Icons.tsx
var Y0 = (t) => {
	let r = e(9), i, a;
	r[0] === t ? (i = r[1], a = r[2]) : ({className: i, ...a} = t, r[0] = t, r[1] = i, r[2] = a);
	let o;
	r[3] === i ? o = r[4] : (o = D$("fill-current", i), r[3] = i, r[4] = o);
	let s;
	r[5] === Symbol.for("react.memo_cache_sentinel") ? (s = /* @__PURE__ */ n("path", {
		fillRule: "evenodd",
		clipRule: "evenodd",
		d: "M252.794 108.802C289.191 99.0484 326.265 110.305 351.148 135.135C385.113 126.072 422.85 134.862 449.492 161.505C476.136 188.149 484.925 225.888 475.862 259.85V259.854C500.696 284.735 511.95 321.81 502.198 358.207C492.447 394.602 464.161 421.084 430.215 430.217C421.083 464.162 394.603 492.448 358.206 502.199C321.812 511.951 284.734 500.693 259.852 475.864C225.887 484.927 188.15 476.137 161.507 449.495C134.864 422.851 126.073 385.111 135.136 351.149C110.304 326.266 99.0496 289.192 108.801 252.795C118.552 216.4 146.84 189.918 180.784 180.785C189.917 146.841 216.396 118.553 252.794 108.802ZM374.292 407.145C374.292 411.271 372.092 415.086 368.517 417.148L283.723 466.102C302.487 480.585 327.555 486.459 352.217 479.852C386.997 470.532 410.068 439.312 410.555 405.006V317.717C410.555 315.08 409.125 312.621 406.843 311.303L374.292 292.509V407.145ZM251.868 415.897C248.296 417.959 243.893 417.959 240.317 415.897L155.526 366.942C152.366 390.436 159.811 415.08 177.866 433.136H177.863C203.325 458.594 241.896 462.962 271.85 446.232L347.449 402.586C349.735 401.268 351.148 398.8 351.148 396.163V358.579L251.868 415.897ZM368.602 220.628C366.319 219.309 363.474 219.318 361.191 220.637L328.641 239.431L427.921 296.749C431.496 298.811 433.697 302.627 433.697 306.752V404.661C455.622 395.654 473.244 376.881 479.851 352.218C489.169 317.442 473.668 281.85 444.201 264.274L368.602 220.628ZM177.303 206.34C155.377 215.348 137.756 234.122 131.148 258.783C121.832 293.561 137.331 329.153 166.799 346.727L242.398 390.373C244.68 391.692 247.525 391.684 249.807 390.366L282.357 371.572L183.078 314.253C179.504 312.189 177.303 308.375 177.303 304.251V206.34ZM259.849 279.145V331.858L305.5 358.213L351.15 331.858V279.145L305.5 252.789L259.849 279.145ZM327.276 144.9C308.512 130.418 283.445 124.543 258.782 131.15C224.002 140.471 200.931 171.691 200.445 205.995V293.286C200.445 295.923 201.875 298.381 204.158 299.7L236.707 318.493V203.856C236.707 199.731 238.909 195.916 242.483 193.853L327.276 144.9ZM433.137 177.867C407.675 152.407 369.103 148.038 339.149 164.769L263.55 208.415C261.265 209.734 259.852 212.202 259.852 214.838V252.423L359.132 195.105C362.703 193.041 367.108 193.041 370.682 195.105L455.473 244.06C458.635 220.567 451.189 195.922 433.135 177.867H433.137Z"
	}), r[5] = s) : s = r[5];
	let c;
	return r[6] !== a || r[7] !== o ? (c = /* @__PURE__ */ n("svg", {
		...a,
		preserveAspectRatio: "xMidYMid",
		viewBox: "100 100 411 411",
		className: o,
		children: s
	}), r[6] = a, r[7] = o, r[8] = c) : c = r[8], c;
}, X0 = (t) => {
	let r = e(9), i, a;
	r[0] === t ? (i = r[1], a = r[2]) : ({className: i, ...a} = t, r[0] = t, r[1] = i, r[2] = a);
	let o;
	r[3] === i ? o = r[4] : (o = D$("fill-[#d97757]", i), r[3] = i, r[4] = o);
	let s;
	r[5] === Symbol.for("react.memo_cache_sentinel") ? (s = /* @__PURE__ */ n("path", { d: "m50.228 170.321 50.357-28.257.843-2.463-.843-1.361h-2.462l-8.426-.518-28.775-.778-24.952-1.037-24.175-1.296-6.092-1.297L0 125.796l.583-3.759 5.12-3.434 7.324.648 16.202 1.101 24.304 1.685 17.629 1.037 26.118 2.722h4.148l.583-1.685-1.426-1.037-1.101-1.037-25.147-17.045-27.22-18.017-14.258-10.37-7.713-5.25-3.888-4.925-1.685-10.758 7-7.713 9.397.649 2.398.648 9.527 7.323 20.35 15.75L94.817 91.9l3.889 3.24 1.555-1.102.195-.777-1.75-2.917-14.453-26.118-15.425-26.572-6.87-11.018-1.814-6.61c-.648-2.723-1.102-4.991-1.102-7.778l7.972-10.823L71.42 0 82.05 1.426l4.472 3.888 6.61 15.101 10.694 23.786 16.591 32.34 4.861 9.592 2.592 8.879.973 2.722h1.685v-1.556l1.36-18.211 2.528-22.36 2.463-28.776.843-8.1 4.018-9.722 7.971-5.25 6.222 2.981 5.12 7.324-.713 4.73-3.046 19.768-5.962 30.98-3.889 20.739h2.268l2.593-2.593 10.499-13.934 17.628-22.036 7.778-8.749 9.073-9.657 5.833-4.601h11.018l8.1 12.055-3.628 12.443-11.342 14.388-9.398 12.184-13.48 18.147-8.426 14.518.778 1.166 2.01-.194 30.46-6.481 16.462-2.982 19.637-3.37 8.88 4.148.971 4.213-3.5 8.62-20.998 5.184-24.628 4.926-36.682 8.685-.454.324.519.648 16.526 1.555 7.065.389h17.304l32.21 2.398 8.426 5.574 5.055 6.805-.843 5.184-12.962 6.611-17.498-4.148-40.83-9.721-14-3.5h-1.944v1.167l11.666 11.406 21.387 19.314 26.767 24.887 1.36 6.157-3.434 4.86-3.63-.518-23.526-17.693-9.073-7.972-20.545-17.304h-1.36v1.814l4.73 6.935 25.017 37.59 1.296 11.536-1.814 3.76-6.481 2.268-7.13-1.297-14.647-20.544-15.1-23.138-12.185-20.739-1.49.843-7.194 77.448-3.37 3.953-7.778 2.981-6.48-4.925-3.436-7.972 3.435-15.749 4.148-20.544 3.37-16.333 3.046-20.285 1.815-6.74-.13-.454-1.49.194-15.295 20.999-23.267 31.433-18.406 19.702-4.407 1.75-7.648-3.954.713-7.064 4.277-6.286 25.47-32.405 15.36-20.092 9.917-11.6-.065-1.686h-.583L44.07 198.125l-12.055 1.555-5.185-4.86.648-7.972 2.463-2.593 20.35-13.999-.064.065Z" }), r[5] = s) : s = r[5];
	let c;
	return r[6] !== a || r[7] !== o ? (c = /* @__PURE__ */ n("svg", {
		...a,
		preserveAspectRatio: "xMidYMid",
		viewBox: "0 0 256 257",
		className: o,
		children: s
	}), r[6] = a, r[7] = o, r[8] = c) : c = r[8], c;
}, Z0 = (t) => {
	let r = e(9), i, a;
	r[0] === t ? (i = r[1], a = r[2]) : ({className: i, ...a} = t, r[0] = t, r[1] = i, r[2] = a);
	let o;
	r[3] === i ? o = r[4] : (o = D$("fill-current", i), r[3] = i, r[4] = o);
	let s;
	r[5] === Symbol.for("react.memo_cache_sentinel") ? (s = /* @__PURE__ */ n("path", { d: "M16.778 1.844v1.919q-.569-.026-1.138-.032-.708-.008-1.415.037c-1.93.126-4.023.728-6.149 2.237-2.911 2.066-2.731 1.95-4.14 2.75-.396.223-1.342.574-2.185.798-.841.225-1.753.333-1.751.333v4.229s.768.108 1.61.333c.842.224 1.789.575 2.185.799 1.41.798 1.228.683 4.14 2.75 2.126 1.509 4.22 2.11 6.148 2.236.88.058 1.716.041 2.555.005v1.918l7.222-4.168-7.222-4.17v2.176c-.86.038-1.611.065-2.278.021-1.364-.09-2.417-.357-3.979-1.465-2.244-1.593-2.866-2.027-3.68-2.508.889-.518 1.449-.906 3.822-2.59 1.56-1.109 2.614-1.377 3.978-1.466.667-.044 1.418-.017 2.278.02v2.176L24 6.014Z" }), r[5] = s) : s = r[5];
	let c;
	return r[6] !== a || r[7] !== o ? (c = /* @__PURE__ */ n("svg", {
		...a,
		viewBox: "0 0 24 24",
		className: o,
		children: s
	}), r[6] = a, r[7] = o, r[8] = c) : c = r[8], c;
}, Q0 = (t) => {
	let r = e(9), i, a;
	r[0] === t ? (i = r[1], a = r[2]) : ({className: i, ...a} = t, r[0] = t, r[1] = i, r[2] = a);
	let o;
	r[3] === i ? o = r[4] : (o = D$("fill-current", i), r[3] = i, r[4] = o);
	let s;
	r[5] === Symbol.for("react.memo_cache_sentinel") ? (s = /* @__PURE__ */ n("path", { d: "M16.361 10.26a.894.894 0 0 0-.558.47l-.072.148.001.207c0 .193.004.217.059.353.076.193.152.312.291.448.24.238.51.3.872.205a.86.86 0 0 0 .517-.436.752.752 0 0 0 .08-.498c-.064-.453-.33-.782-.724-.897a1.06 1.06 0 0 0-.466 0zm-9.203.005c-.305.096-.533.32-.65.639a1.187 1.187 0 0 0-.06.52c.057.309.31.59.598.667.362.095.632.033.872-.205.14-.136.215-.255.291-.448.055-.136.059-.16.059-.353l.001-.207-.072-.148a.894.894 0 0 0-.565-.472 1.02 1.02 0 0 0-.474.007Zm4.184 2c-.131.071-.223.25-.195.383.031.143.157.288.353.407.105.063.112.072.117.136.004.038-.01.146-.029.243-.02.094-.036.194-.036.222.002.074.07.195.143.253.064.052.076.054.255.059.164.005.198.001.264-.03.169-.082.212-.234.15-.525-.052-.243-.042-.28.087-.355.137-.08.281-.219.324-.314a.365.365 0 0 0-.175-.48.394.394 0 0 0-.181-.033c-.126 0-.207.03-.355.124l-.085.053-.053-.032c-.219-.13-.259-.145-.391-.143a.396.396 0 0 0-.193.032zm.39-2.195c-.373.036-.475.05-.654.086-.291.06-.68.195-.951.328-.94.46-1.589 1.226-1.787 2.114-.04.176-.045.234-.045.53 0 .294.005.357.043.524.264 1.16 1.332 2.017 2.714 2.173.3.033 1.596.033 1.896 0 1.11-.125 2.064-.727 2.493-1.571.114-.226.169-.372.22-.602.039-.167.044-.23.044-.523 0-.297-.005-.355-.045-.531-.288-1.29-1.539-2.304-3.072-2.497a6.873 6.873 0 0 0-.855-.031zm.645.937a3.283 3.283 0 0 1 1.44.514c.223.148.537.458.671.662.166.251.26.508.303.82.02.143.01.251-.043.482-.08.345-.332.705-.672.957a3.115 3.115 0 0 1-.689.348c-.382.122-.632.144-1.525.138-.582-.006-.686-.01-.853-.042-.57-.107-1.022-.334-1.35-.68-.264-.28-.385-.535-.45-.946-.03-.192.025-.509.137-.776.136-.326.488-.73.836-.963.403-.269.934-.46 1.422-.512.187-.02.586-.02.773-.002zm-5.503-11a1.653 1.653 0 0 0-.683.298C5.617.74 5.173 1.666 4.985 2.819c-.07.436-.119 1.04-.119 1.503 0 .544.064 1.24.155 1.721.02.107.031.202.023.208a8.12 8.12 0 0 1-.187.152 5.324 5.324 0 0 0-.949 1.02 5.49 5.49 0 0 0-.94 2.339 6.625 6.625 0 0 0-.023 1.357c.091.78.325 1.438.727 2.04l.13.195-.037.064c-.269.452-.498 1.105-.605 1.732-.084.496-.095.629-.095 1.294 0 .67.009.803.088 1.266.095.555.288 1.143.503 1.534.071.128.243.393.264.407.007.003-.014.067-.046.141a7.405 7.405 0 0 0-.548 1.873c-.062.417-.071.552-.071.991 0 .56.031.832.148 1.279L3.42 24h1.478l-.05-.091c-.297-.552-.325-1.575-.068-2.597.117-.472.25-.819.498-1.296l.148-.29v-.177c0-.165-.003-.184-.057-.293a.915.915 0 0 0-.194-.25 1.74 1.74 0 0 1-.385-.543c-.424-.92-.506-2.286-.208-3.451.124-.486.329-.918.544-1.154a.787.787 0 0 0 .223-.531c0-.195-.07-.355-.224-.522a3.136 3.136 0 0 1-.817-1.729c-.14-.96.114-2.005.69-2.834.563-.814 1.353-1.336 2.237-1.475.199-.033.57-.028.776.01.226.04.367.028.512-.041.179-.085.268-.19.374-.431.093-.215.165-.333.36-.576.234-.29.46-.489.822-.729.413-.27.884-.467 1.352-.561.17-.035.25-.04.569-.04.319 0 .398.005.569.04a4.07 4.07 0 0 1 1.914.997c.117.109.398.457.488.602.034.057.095.177.132.267.105.241.195.346.374.43.14.068.286.082.503.045.343-.058.607-.053.943.016 1.144.23 2.14 1.173 2.581 2.437.385 1.108.276 2.267-.296 3.153-.097.15-.193.27-.333.419-.301.322-.301.722-.001 1.053.493.539.801 1.866.708 3.036-.062.772-.26 1.463-.533 1.854a2.096 2.096 0 0 1-.224.258.916.916 0 0 0-.194.25c-.054.109-.057.128-.057.293v.178l.148.29c.248.476.38.823.498 1.295.253 1.008.231 2.01-.059 2.581a.845.845 0 0 0-.044.098c0 .006.329.009.732.009h.73l.02-.074.036-.134c.019-.076.057-.3.088-.516.029-.217.029-1.016 0-1.258-.11-.875-.295-1.57-.597-2.226-.032-.074-.053-.138-.046-.141.008-.005.057-.074.108-.152.376-.569.607-1.284.724-2.228.031-.26.031-1.378 0-1.628-.083-.645-.182-1.082-.348-1.525a6.083 6.083 0 0 0-.329-.7l-.038-.064.131-.194c.402-.604.636-1.262.727-2.04a6.625 6.625 0 0 0-.024-1.358 5.512 5.512 0 0 0-.939-2.339 5.325 5.325 0 0 0-.95-1.02 8.097 8.097 0 0 1-.186-.152.692.692 0 0 1 .023-.208c.208-1.087.201-2.443-.017-3.503-.19-.924-.535-1.658-.98-2.082-.354-.338-.716-.482-1.15-.455-.996.059-1.8 1.205-2.116 3.01a6.805 6.805 0 0 0-.097.726c0 .036-.007.066-.015.066a.96.96 0 0 1-.149-.078A4.857 4.857 0 0 0 12 3.03c-.832 0-1.687.243-2.456.698a.958.958 0 0 1-.148.078c-.008 0-.015-.03-.015-.066a6.71 6.71 0 0 0-.097-.725C8.997 1.392 8.337.319 7.46.048a2.096 2.096 0 0 0-.585-.041Zm.293 1.402c.248.197.523.759.682 1.388.03.113.06.244.069.292.007.047.026.152.041.233.067.365.098.76.102 1.24l.002.475-.12.175-.118.178h-.278c-.324 0-.646.041-.954.124l-.238.06c-.033.007-.038-.003-.057-.144a8.438 8.438 0 0 1 .016-2.323c.124-.788.413-1.501.696-1.711.067-.05.079-.049.157.013zm9.825-.012c.17.126.358.46.498.888.28.854.36 2.028.212 3.145-.019.14-.024.151-.057.144l-.238-.06a3.693 3.693 0 0 0-.954-.124h-.278l-.119-.178-.119-.175.002-.474c.004-.669.066-1.19.214-1.772.157-.623.434-1.185.68-1.382.078-.062.09-.063.159-.012z" }), r[5] = s) : s = r[5];
	let c;
	return r[6] !== a || r[7] !== o ? (c = /* @__PURE__ */ n("svg", {
		...a,
		viewBox: "0 0 24 24",
		className: o,
		children: s
	}), r[6] = a, r[7] = o, r[8] = c) : c = r[8], c;
}, $0 = (t) => {
	let r = e(9), i, a;
	r[0] === t ? (i = r[1], a = r[2]) : ({className: i, ...a} = t, r[0] = t, r[1] = i, r[2] = a);
	let o;
	r[3] === i ? o = r[4] : (o = D$("fill-current", i), r[3] = i, r[4] = o);
	let s;
	r[5] === Symbol.for("react.memo_cache_sentinel") ? (s = /* @__PURE__ */ n("path", { d: "M17.3041 3.541h-3.6718l6.696 16.918H24Zm-10.6082 0L0 20.459h3.7442l1.3693-3.5527h7.0052l1.3693 3.5528h3.7442L10.5363 3.5409Zm-.3712 10.2232 2.2914-5.9456 2.2914 5.9456Z" }), r[5] = s) : s = r[5];
	let c;
	return r[6] !== a || r[7] !== o ? (c = /* @__PURE__ */ n("svg", {
		...a,
		viewBox: "0 0 24 24",
		className: o,
		children: s
	}), r[6] = a, r[7] = o, r[8] = c) : c = r[8], c;
}, e2 = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAIAAAACACAYAAADDPmHLAAAQAElEQVR4nOx9CbhsVXXmWvucqst7AmpQwDmoDUgQpTtGmcRIBEHhAwxEMRpCjEOa2NoK7/Hw02drGGSUJE3brdGOHe2gaaLSUdMmxAAyPhklpuOswYHG/sLorTp776z/X+vUvQY1DHeoe9/deqnp1Kl6tdZew7/+tU6StbVVryRra6teawqwla81BdjK15oCbOWrla1o3XHB0/doyvCANJanSSc7aLa/WZ2RonfION0hpd7WZLlq3Xk3f162kqWyytftH3rGS+o4H6s5HdaM66M1N9WELzpWSblW7cwIdmq3glvha/7c55siF8/m2T995Adu/aGs0rUqFeDbFz1xXcrbnpyynKgm9JQhUKmJwsWfVgg7Zbsdi5oyVM0azwuVIJmi1M5ew/NFLzYF2rTuw9d8XVbZWnUK8K2Ld3+FlnSmjMvjG+zsYv/EkQkU93P127EdaEqho2LCTRXWwJ6rkhvRXOx4e81ukr1GBSlUIDFXceE9dw/e8dhPXnGXrJK1ahTg6xc/+1F1MP6QjPSl2hXBrtdSadqxwxsTvmQIv9rjVJMJ2IRLq1DHiYphFsEFnU34cBF2jOI8Zi1qp0qlyPLNLOm4R/zpVV+UVbBWRRbwpf+913NnB/XWcUkvzUlrSal2VWquardaXa6pmuBMtqnWJLhfqtrrYqbeVMVsgR1n7zV9MLWxcyiO8cf2vG0V0yB7X9Kn2KMrfvSrz/tdWQVrxSvAl/9y71+sST9rVvqxFGKF8BsTJm7VrDbvFyhDqU0pqSk4JptEcZwpQ8GxJmEKHvscAq/Y7/aaeRC7H3+NiV5wDB+/595f3eetssLXilaAL35u731mVf5PTml9B8Fjl3NXw9qbEMWEbTu92C53wUulkohbBgi6QAlMQUyJTNj4g4WwW2iG/TyVlsPcPxWkVwZ/r0UO75o9et+TZQWvFRsDbLl0n6fX0l1lQdv28NmWv1fuYUbwAj9eG0T+JnVFtD+q0mYEeoz8zcfTvzMWSIgF8NiE3thx6umgIoDEuZRZRKVtaMzUMDuwwxgj2NP2zAkzf3blR2UFrhWpAJddtv+jm9HoWhPCkyEsM+xVEPAVCA9CrQj6LOoXpntQiqaLgNAi+zQriAQ8+jcBtwgORx44th2VRF3wkQZakCjmQ/i44D2wGVACZgtqZqazkOGQ9Rd/4UpZYWtluoCS/8RM+5MzfL2Z67GJo9PWNmYLE17GJt6xNAj8BH5fzPwXuANt49ZkVuEWEPwl3s90DY2dp3FXInGLILKx6A+mP8H02+fDdSQEj/ifWQ+V1l686O4jnruTrLC14qDgSy/f703jXA7CPofttR1p+1AQ2EtmqM5QDs6e8mlgsZHWKQM8gDq1tSwBRqNRyNXeZP9p0sDiAcVOt2OZCZqc6ecR+eEBIwJEgBYrmJrYR9gXwCkSPlZlhySD99uRh8sKWivKBXzm8v1+oSnNVSakgUIWELBJsvSm3cw+c3i7NRNuOT6AHyG6Z767SLgC5Pt0EwCEzJ83hvqlcdam81gCmgQXQB8/TvY6XAFjC7qBhFygII2AWtj7CxWHamCKd/J2n7zsD2SFrBWjABdddEzzyCfcfpXZ6z0Fib35cCJ1kL7taqJ+UIrO9rEFdyGwwrhgTAi4wr+bsIgEQsCtxwUmeNYFCAXDvw8yj3c/DxTRtn0DZYLQsf1z8QAQsQL2vj3fwExQCXSUmvTM9f/rb74jK2CtGBew7on//w2jkvaE4C0flzRCCofVmlCJ2FoiaEJGaKbunBPdQaJLQLAD841UEOm8uQZoh7kBpIqGFpgczU3YYysBKC2+RRHY3gIUEL5GUoIlgVOw+MFOmuw16F8suhL7DsOc63n2+BhZAWtFWIBPXHXQTjk3N0vO23GfM+VTRv72splyz9GJ5xeYeSHub7uyKNI6yM8AgyZbdm8R/QC6M0akb6khYOJCV6F0DWZBWsC+Y1cKaJYJXZsxwkXsfksFgRxg9wNORjqYCRshwoB1EKIE0hy97Scu/axM+VoRWUAng3daVL5ttijf/hDt13FpZFztz/z3yAzxyFI4wLqAb/F4bFH6yKzDSAdlVDxDGCFTaOy5Oqg4VwF4xKi/QdZAFLEmOwZBIm7NBlRFgE8E0Xa9w8yZgBNBJ1gVgk/MEkwd7HXTzwYPzqmbp//3bWTK10evfPHP20b7Lz0ea0ISFOzghYniFaR6cMMNIdxsimF7t5ikYZPtcWsRP1E9Hos/QkZCbBc2AudU5BHiaSNhP7HzwLxofG5x04/sQgj9MD9wqTMXkMgVJXyB6KO77+/yrdO+/PWbZIrX1GuoGel35zwwy9yaNbZdWWzHpkEZ19YUoRXs6nHx3TqbB9V2u3SWuI8t5x/BUrAWgN07b7fbe0ZlILAk3cDSP5xPYDEMO+Bxg9Ilh48DF7DqcbLPN8GnxotGsASIH5QFJk8AEFzgNRaVoHz6tluO2WMoU7ymOgj88OVH7Gau+WhkWURcCoJwpn/YpRBCMT9gwiGzB45XILfioLD5fK/rm00wZ4Bw0DY8gj/4eoSQsAt2v0UWQaDfwf6Ck6OqaAfCmCcgPdnzTooa0WDhYyICNAjVY0+hLSk0KOavnvCk+x7/cpFb/1imdE21Aozb5g0I6iqTvgbYDjEZR/0J1ADhqRUpHP7H2q1IE0dhlyJQbG3H5wyYKKEsZFkAwCCTVG6FypSgRPZjQNoZ+WNLTWgZE9it+RygwQ1PWsy2QNwgmZhC2Hs72+74Gi3BIeQHDdJD5o32nVE2nloFmNos4AOXH7FdTcNv2EZbR8mjnFsc/jHbCv9dkP+j9AfejwE7ntcht8eOBhLYJQi4tID1LEMYVAeGmqwsEiGlaxC1W0bQQsUs8k+jogOTXEsmUNYh3oPIfxwAUM5pyM8EgMTaIWqJ/EMmYOEisgRYKOgGapGmQOng7S/5zFTWCabWAozSzG/Yj7y+0HDb78nd7cGXOVumewzKuDQCr8pdjl3d1ajuQQ9Q5EFcCEEzXEtmOJAHpEovDmNgCjEwcbbI8QpxfwBApIPgUxATJhM4cIaR7ewBviSMPfISdYi4wY7ne0wJ+JI7CTvsdXb0mgI8mGWO9/U5I2GHDBqm/IgBKiP1iF2ZeDUo/gtlVih8h+4h/JpYEqB9DmAIicAAcjGlQJHH/D9/hIYF3hy+38y+CbypiPoh1EJP0eBTEE9o40wCFhISy4O4jwAD9WX6B/KQXB0tRjjizqMO2mH7i//qDpmyNZUKcMHVLz+g6/RpyLWVFTmBItTiPyfZPEy5CNlBGZT7zuJB2418jWrQ0QLgPkAhZXaOoK8wCRSU8Fg8Ml0ATGy727PiglpxB78CX99ZRtjQBBUzA22akMbwOmL/6p9eGUtQ7lACuBcYqswgph3Xdb9up36vTNmaSgWw4Oy3slf0yMrJXod1KID1u8YtAzN9CBSYfMsgfgTsv3poo0jZ7ByG/FE5EApAxDDTMPs4tJhrgN8vqPKZZpj8rNLE8EJBJEXa1yJjQFGZT9AXINZnBRJKNbYPblF4gA40hZYACQo+PCVgDxn68VqZQgWYuiDwvEuPf1QZ1u9x12d1UCfjt2wY++MW1qB2ZH8yzGZRGHEBIoOe2WuvUSVQ6UOJF8d0iOBJ6aiNFXkGxPTs/phBnG1TE34hpCOtKUWL4039TKZqWxjZAFQPloPwL19HjFCcYtpWFokYEDoTEeedCxTti73k8RdfcrlM0Zo6C1Bm0iu7XLlLweQuhYImvCrCTaX0tSBowSubC8CGhJMuUApG3uoJuecHrAUQrwdKn5z+xeKdvb/N7kQgRDcclQEnLYzleXwDrEWidskgFwYcCeXEIBsgjBwQZDDcALloeISWcASSA1gIZJQJbmCqFGDqkEAz1SdksnkQcg3NFRsCyGgbeH9r4dZAkJyNu4F2RAMbMcTP/xL3q0XphvDZcSMZWv6erB7Uyqw5grHF7rN1aFXfGQsf7DXhn6GLhhPYc3zdnh81A3vfoOLPagkVzxk6aFmlfa79jSxWyPa8IZKGOA8Q8wNltOdaoIisExS8374TagrVUUgoylG3HX74epmiNVUW4IzLTnhWZyXfSmgXvhNFPcusgddzbykDLtB3EdYFq9e3M/r5CMsqk/TETAHFXpaGmSOijtAyhENOX7D/EWZ4+tZhxxbAuQJkhx4lJzggU4vqoE4HmkGWIflA8CkoJGvgUs4SSeo0pBbAE2rOGSXnxOfti8+UYTraPvJ/yJSsqVIA2zGvQt6fvXgDYTLZqjT9ZhEsbyueCjLkLplkMGQFCsoXbThDM/zXXQMTNyKAwAK0jODLGdtZ1jAyqAlUcJh3CLj4a0gi2uoMD4QeaCMBhWzA4l82S5MV+f+AfQWZeT/jxMQuBIeTNXnaqE5Wayr1Dsug4TUFuP8CIeey9GvZsmxsJbjazJy/rV7t4561TYl+PcgaX92PQUxQ0BIkvRNHnq7E8Bn6M2mDIwd4jLgxEdVLLC0A3TOBi29ilvghcGaSibUHtAojFCEUaSJuQUgIwSOZLAYlMnOAKUBcYLue6WJ2cgJPQkcBNSz7fe2IV+z01E9+9PsyBWtqFODUv/33B5hwd+x6+q24Jche7gXzB25ArGynMPUoBdtrpG1XYvbI1ZuoCzhNlBgilQGgDvEE27UQLyBblhEMVEjVwzQzNybLBh0j9jm0Oybowm8HcLewmoREEbhAG8hEzZ22pIAAJXSb5TgAmgqql6sT6oaF1ecWNPLh4Eg76ftkCtb0WABNx3Tmz5nmiRDtg39nqZVKgGY9YAJI7iDMvl7vlqGK1/NZIOoIv9kmJYhrcmioJ2DxkOtFfEGiYIOiDoqKJZoAveSE5gJL6hMLPzTmGbGA6UILbFkIP2qYeCsVtsCem8xSI9xFi6JEgiolEFIrPyyjDAm1zEfJmgL8+DLU7mXw6R36sqr7d+xl+H77eenrq3P3oRiK35I7k4qhvvtB9M4EbYHIIiSz7WyRuO1XEjktBrANmyxZILaAmMFwPgVQ1DJM9DDCc0qAQZ3zRHA/9UAwgAQoJtLGzNgBhYJiwh8QCmZJET0HwAXIJbT4tY5RFDLhj5EjaHruLcccv/OeH/vQ92SZ11QowIZL37K/Wd7HeN9eQwYPzD3A+q6jOwiTj7CfUAx3qWcA9qMDc4WCoA6HzQlLALgHNE+D5qAt1dI9cProHNgpCrROuZthGFjWzaR61gxhmqAtyBOPLbP6D+WccWGG0KAcWAvr1Rn0UtaHUTuw7wN3AFyAISi0oXWKMpSE7sQQwkPthB+UZV5ToQBjTYcz1SttAEDI+227Fk/T8GMzDawM3cQqsnbcgGANHDdpXgB+usbLAHYexOCE7akMA8JCVrczM16iuQPoHJs/GfbD2lg6WLsO4SVRR3LKKUAGfcIGA3AIUDRqlTtfhyggmbIOaBFSCNzTwxbWgD1rpoAZ4S0HDCjB7ZIOkzUF8GVAz9GCPmtxfAAAEABJREFU3B+7memep4AkVyL6J06PFLDlLYsCIHmQCI64i3EB+3iQKiLp6wpTQ9v9jTowl3gm0MpglfHOxLrR0MN3Myx5lBMDOpC+GiANRQwRtkegomZ1PjCifwA8EHLmpJGWbUKd2Rj8nJ4hwEmY27FPNPgI57Qc1AJGEXYqw6LkA759zJvXPelj590ny7iWXQFOvPSU3c3kP8Xz/4YKQMYtBI4dTd+bWKWBGLw0nHhrlsGTeNKCkgeCygKQ7TIL3+x1kjjh1HOY/+KkLbKGWBVi0o5GEQsRBshA7QxAAM0NILUDFk1uICBgBH4NTT7VCmchHNTJTJPqLJpKmrEdBkvTsT0ZWMEInYvFaWbOU8J3boa3DfNBdpJLZBnXsiuACe4wMn0h0NoyuifcT/MPc99wlyErgAkvxPLCUiANx17KYF3AFSgzBbKFePKWpF62itAMBD8AFJBSSSNAoYc5XybNUDlOACAE0T4I2sneLWmAEfgpaggljs/8PrMAhuhzCBzUYBiTstTCNSBeAInRUoQWDqKhA3uRbO0KYHj+ITT5kfYBVIOgPc3rKd0tf1gEWuaDmf8jNUMFsOO+bn3yA/Iu7WMCFnGUrd2UfnR2wh4QNhay+RN5A+r4MBBGfBmcovO+IYDRQKII+cDWd5kQkRWKoKVWb3Ba+sB5Q8qhQ96YFAoKAIp1ZUXPAfuOlOgUjM9BssxrWcvBr/3U5vVW/bvDhJ2Y9lWPA5DS0RIUNm/A1BMUQmnX9mIpHXH+ynSxNGwMLWD8FYL5zhIAX5CVwIbMDi/xmZ2AyNnjzzoiWkrB5rEKIUu4hJAGnBjE5BGzB+BMKsjoLQGljKjBbMxIaY9g9l1lLSlAiQhMY7sV0MbMNGWUndC14CWjNqMshBJy57XMkvf95Q9t/rIs01pWC5CH7UFouUEw1wM/gH6rR/oM7HIIWeqw0jWw5As3YQHZuPFdj8dWlfMacSIlLMFXe3aAOMEet0zyWRUGE8SqevAdUIPCHJ2WBQJFfAjQzvYoJkgMCkeJIBJ1N8Ie8zYNyPZhScjOMeOkQWYAg0TwgMWkQYMYwBTCMAVS2QaNp4qC4hYUp8IKbKUKUNMhHvh5DEAXwOAuHpd4XN3Pi+9FloY5xku8TgCwBwQR7Fmmg3wNUJ8pRWai4O16BIdpL8AlVAyVYFwfDKKWsb739rFtWLexbIKE8QqghzMFxIXLn86RP8vtM9oSTPbm7wEuIEZg1pCcIErQOXnqCGvBOTaJMYn5o1+xk/2hLNNaVj6ABXiHw69D2Kzt219nuTXuI8+vqP1XjwcAy1jdXtERBKAVwCwLRVbT93hhEGVi4noWx80QS+BxZcAUEnUBUxJLBWdYuDUjjc/iMfY55r1TypYLdNjd4ACYOMd1KONmoMji8VpNAwsrwC1o+d6x8nXhcw1em5HObpH8gUMAjsLYnAX5BFZDwHF4bZTwPjumndn/U69937JxBJbNArz602ftZf7+cQzyfOdXpE/0srQCyPkTIVgAQYX8GuzggQu8cAoYi0Zk5mXnCCSf7uUFo+xN4SRrFU77sE3LQNBwGbA24SgaFhEBBqDvPAbGRWUxikS4QeIAH5Eq1Q71xQRcgD7J2aAtcQtMnVCHiElj90kTAIicVJqZwbS0KIgGsjmJ8QtlmbKBZVOAcWkOK8H0IcDDXZ/8Fi1dLARZPNAx7ye6h51fOJipCep1cso4WBxsFEVxkHUB99XCEA9Bn3ozZyLxC+3eqOgBmMtkCyMLQI7P8h28takbAk/k7igYoPPMysAmtMyKUSagYK+nAfOI7Px/M1qDTu392XvMIOzqgBFxAGqaio8p5XybmDuXli0dXDYFMFP/YmG5d8Cijfv7SPtC2KwCFgaGQhI3hz22hF7B9gF/W6J0jFyfrdygCKMKyMJew2mPYpkDf3iiRk0NbWDNB8QR5wAPnDVgcUPOrETZJyWSBEgrqhJTIoWl54b5vY8qAD8dCkUNbMQnT/LkyRWR342DioBbYKqJVx1xy47j8iJZprUsaeAxF53xyDLc9gce5Q8C1UsBAg24GZHWYVcDEJI+OyiBACIFzO46MPKlcvc7p5+dH+wCUBL8i7sFniOoolAMzn9Baxd/BOQRJAdQytV7iZOziREUZq8YAhpGOufIQyEshW4hj1RAAyDEK4MYPGuqDWiLqR+dm78OpjDTxpbnG3u3Uir7vfz8V/+dLPFaFgvQzWx3UO2BnhC+m/9hZfcPzLYpAIGUCAALtx4COXVqL0h7QtiYwR2j/uK8AKC3jUS+3zCW4JAn8oLZzS+OKXDIH0sD5B+23ncM6IcugXUIzAeKOZHS2wEUiiFkFIIauiQFSji0+2hjN1BBkVH46AhvNgUA5MUH8/9tdrCRtkdpMqxsgDhg61AA270Hg3HvuD6E1vI2fLeDOg4IcZ95zAXT6ameU7Xt18zBAaieUhXyvhrO8QOkk8ASyi7vktgN4MQ8Yn4eF0QXTyLg61BhRTNH13nlUDkAjFGCOtvcg7sWlUNWdYXdQwOzWuMgrhH9M/yaytaw8ZAwpJ0YfAJS06B0UDEGhcxpul+WZUgHlyUNtLLvwVHZ8wAwtzThUALQuT0e4AAHDwzLwJWFytB4Pw7jhIHE+2KSc+slWVqKBmBSYs2vgx9u1QXNsrLJhpVGteohcf8Kj64tx0cVMoeSBXNNYtsAqvtO69aO3GHla2NL8TqJ1JKpIAEp4AtkEOD1MejoyVLGFlT0GYy7YZppqWJQzc2BtCg+zex/we/+xYws8VpyC3D4xz+4u0XeT6DfZsTfgz3qAmUXBn7kxtvA0IfrHcFUAMVoUMC7tQnuYO8yGoIuvsvRkev1A6cIqqOCGuaf+D3YY4kBISxHk2q4GQL49ONCCqlPkxzYfZSYYbcgvIYnKHyTTxtHUNIScsLn8KsQglJaHwQtjPpBRzIFHrLg3fnEC1irJs8YcrGvfblLZQnXkiuA5f4vikCOplUC6SPPP8rBNdwCyRw5drzTwvjjQfiO+Km7hj4TSG10ELc0/QzZJ0bOewpAAxLPwsQhYuf9es5eWV2E2clJozHd6Xwd1TSRQtaqD4LIHBlevUEV3gPTJxHQQFVZObBikb02QCbpdERPGSs4iChPJ/FUEefEACu6gdWtAMh5+1IvwB4Xdm/W+Ve9+tdG2zcDvxjkNKhe2VPWA7iTE2gfnN4XSqIheJL7fG4AEjzQw4qn5w4S8RmWbJW8nUgMixsMITOwbzysEkMIkC1g9oCiR8ArBc4AZJqqbA0mk6gj8lQYWTgITQuVECXA76PghT6izD6GyiDRNAd1gbfLEq4lTQMP/YsLZro7d/yB/egz/Y73wI+7vRLxo2AHXqyvLVm/tBRe5xcRrx3AfOcoCTt324s/ZO3ApHZuysWxPboDZdYf5H/SyNnU41NipO8qgBMhkMgO4riCgETXQV+qYhjpHYvOSW6qdy96xxEgLG9RQfWQuQ5Zg/aY1UCGspMGOIybGjj3SYb17l3fePpht8sSrSW1AKO7djrA/tkzLIKUNvh4PWs3IGH8dCFsZt7VLYMG7VvC/FvgqMRlgQx657+neTVF1O8wjgRVrLcIXtSrXpL3sf8+MDo6yDT2bXR5E+4tbBpXzoqH54aLIauQMKH6AALGFSj0SBDO2TkszlJHg2vn/eiIIkhZ9ggB/oYKzYjGikplW1iB/ylLtJZUASxeOpjWsrgvF/r3YPcQ2mWqF1F95Pxk5qQ5BnAfN2BfEscJtE+c+FHqnOknV6D65L4giMBN83nvKkjiE2Xo5ZlOak8aDV4PLIGy8p+9dkg2oDAeIG2UkBF7zon3kVVADEEIG7D3EKEkKpPebELGMGZbAKISgEQcQZd5MYqmaVavAlj6dwjbb2Dyq8Zu7hk8jZdxnd/v5hwCyl7/92CRFqD6ENgUbBti+qRz135SkPKqUP6AwI8PdGQIVv2fXHzAmESox6k/Gn2EGhPnSeCOQ5RcRUZ6DhA3ZI4xoOPEMcwQYFcyWMUo89rruPSYKycnWLVUh7jggATf2NJANKEkmiYkmnqw+BT7KkuwliwGOODDf/a4qsOv+URNB30oxD4LIPzeVg/Pm9i9seNZNXOmUK29Kwh3QNJf8t8su/DdoqdoEZMw3/i1w9r3GRo0AFf/ILjoVkPZG+AxQQolYFgJ348tTpAgEaFABTBUl/mJMxOysw5YUNLq1ylDxk/VJZyc+rjBy1ssbieHkmktLOU86NTNz1qSy9ItmQUwgOfw/tIOGuncRIDc7RzVFMFeG1WXcAXeHha5foq0K80Jn4pUSbqgBYi6AE14KISPefSJ4Dyhzw6iNpSYLMbFKmHhsT6GpvpIOG52nKXhlBBgTDGzRH32hNNNcgyRTCwtIV3hcDqUi8g4rkFEZqThDoIwOCcIOMvdLEsFSWRJFGDpkMDUHMLUjoFdIHqIqTO4fG0UdFKfyvUBofQwby/8Gt3AZPlw/Ffy671JBIeoyTorUMn+DQCAxyV/rC4vn+7t9zRmins9iNRv9cwd9kF9GHiWGAfIa8uJP3ZmoKex3rxCQ26KwLi/4zWr8J5obgXyx1sniTjC2DhABBJK4lCJX5ElWkviAva46KLh9vdu/wPzkkOafgoVVb+k3mcV5nziEhgbBP2bHHp3A+KpXNC7+lkAwf1j94Xb+OpBHzd7XN3Dh7z2UYJ7WGdx68TjOmc4oHx/GFbEP0n7FlT1XJKP4/oE3phGLNFTQ566RAhbSUBDMMGqBwvgNS5l6Q0obdx6h0ORdVmfsnnzv7lTFnktiQXYbvaRB5pwhvTzAHq6wO/VIVzi+rmdw/XhGYuXf3vhi84Fir2r4Co+L9bLvb1iUIR+lSBCsn4swVtP/RC932n693cm8WvtGTRperW4tx4ROoR3iPeBUMiZBH3RySfU+sQKn2Zm+EK2vzGtRSN+/WlNY9Yp3BqMoQ6wFA4L06J0pI5xWDXqDnpvIwfLEqwliQGs5H2IB3etC5SlWo8Fau5TuNQHetwLfermibv2Y95dEXqqV/D/PViMrR1TQ0neqN7/bY+vM5l+3p663H76rw0GM9+68j/q/VqynvPu+iQ71RMNr/sle++B5uP3t+Rie4cRa1wkSoJCAulz7geH1wDRa9TTvhSYRPY8loFEEz1HxZ2Fdx0zKElhI0oPK9O6GOQIksjHZZHX0iiADA6D8MnKCwjX/X3crx7xs8GjttGj7QHixO/3wq8hfHGLEPP8e+Mdwici9GWrv7x7dvRPn7l18453P5Dvee3b9Nt2gz+MdeVMv31PHz3HPvNEE+XLNaJGzxG8skxCGMrDSCiaqCeIhxVsOorJo8hSxxgfJ2xaZCicffy1ki9Q+suVZZ9tUGVJWEKLHgPs/Ud/u0fK9Vq/wE4bETqbNXzcW58NAP6NHT0x+TlJlNP4mKhf+SnCL9xN0I2bzKCetmXDI/5cFnDtf1rdtTbjt9t3eZl6hMgYwOMDZ+lxsZYAABAASURBVI4mDyOdoMa00fuOJboAengYVytE9bHx97FrOJGbWGIQLi96i+Lzwe/dtMvVsohr0S2Ahcov8UIPGzcI26I+z/AIJjXAn6BpODpIV8AYXd2Ee3lVadJ9NpAHdr7rPbYj6rJ5y4bhuaIzCw6iXL5J/6/d/PrzThtf2DTpIzWXnZMXCNhEzg4kpyozWggvxSsVNpFxohGRVcrkiaB4HVM7NrM7twWbhOkhz53MdcqiKsCiB4HmNw/jxZu9bi/Ot1Rn9aD4o8MyAXuKY/bOBkoO8RaHWPy6AW0wazn9I2oJUITma/ajHrhlwzbn9Nd5XKx11abBFVruenZq9dM07CViTwaIHseUsAs+nyppf02pjD4FdQVnR1JKkTMklItBMsGQU0W/Iwkl2r5YFnktqgvY879dtZOFSV/xHdzyOjypTgI9YOzVsQGhwP3anG3s7kAC8SVBrYupYGRXcHnqZ/+/dPa+O495oH5+Ide+p49PNSvwDpgAyp4ziD09lKCmBGVF+nkEOkdonyCCUI/AOHlR4qaEY0yca7Ln72/Y4TuySGtRLYD94w8nSIqGjxKesXrJlu3XRSc1gZ4PMFfwmcvxK327RAAoUUVjMPZXd62bOXI5hI/1hVMGv2ew3Vt9Ig1LgN5rSCDJU0dONKGo/WKjEpeeZZTI3ge3ABEekj4Ey9DReyaZVV3US9EuqgJYpH9UhEjOtCFaNmRbfQ3IJJA+maSBceUtQu3SzAWBfkkerT16Z8JPjxoe+ZU36qws47p80/ACC+ffyjqEc048bQ1XkD1cDCCKpQY2r3RRmkZrMvCCsU85pYvA+9ARBQpaTvUoWcS1aC5grwuv2LHI8B8U4xGYyw/ZZF+cxBGRP34xTvUQmWP0EmOlC0hh8kuKkr3DtrbZbrlzm+F+yy38+euAM8Zn2Zf7D7xODBvUYjylOizlpJJ+1hnj35L6xjb1JBjXoW98JFZcuNoRxXY0u9v7T91pUQZLLpoFqDo4UrwdAhx/595UL+M6J4C5fq06ZwEmeX9KnuJltn/HGTUolvrDphkeNU3Cx9r5qe1G+8rX1NITS50GLn5BaXcN4rc1JhSylU3UzT17h4gC8gKYTkZ1VRjNrH+ZLNJaNAWwci7Mfw3z7dF8mVfyDYo3hR6xQB9N1x4fCFg20MMw/s0rr30LAZupWh87VnN7X3OkgULfrUEr4dxBRoe8wqSWYCNzJJH6PGGJ/oRcHQsDkpjFM6BMohlb2hbNDSyKAuzxh7fsbMDO82JWHwexgCAlJHF5TOwJtDjKFzEdaTXRGCrirN4e4ROv375zy4bBpTKl62826/+zTf2KGj6/BBxNcpHb9CgzazAAImicHB/vSa4cJeBjqy0854Qz73m8LMJaHAug3ZGRt9cqPanDTT0Hc8V95/CFb69Nj9tLX82L6wFJ1HSvv+G+bc6UKV9XbtQv2Bc+hzudXlwnlxTCP74kdwMqc26BOsI55M5NwO7IdBsS2YNlA40cKYuwFkUBTLhHscwbNG+mejlas1DpU4dxJfiB3jkhMqkBiF9rzREgoGhltmvKcbJZi6yA9cP70tvt3/L3k05C5xIEiFW1HyuTw/zzouTBaWQmIDEpLadQCF4CcVHcwIIrwK4X3vAEc3y/6DAtTL2PVqrxD3S17rvzJiaeVULt/b5GgZ7CB0DUbrjppHVflxWybt2sI/vH/RpDmAgCWZ2k+U+Eg2tcbxxpohPLJJSkjxP8eboFRQubPueYc+99gizwWnAF0K59pbN32lp6DMAL61Hs8f5cp805PCw6oXA5O4PduX1mINd+ceNwKiZrP5h1xUb9kgnyDOlJySIcLiHEAGjmAzJ25Lo0RJVp4mqUNzwQlGhPY/r8SlngtbAKsBmkKz3eo383+dqbeWF0E+PdA/jhrldn3cz7KtGmhR2DgXC/KSt0PfIR6V22i79BW1YcICrcz31Q60JGuRjjZwozBXH3kLyalNmI6vUQyyxOcOh04daCKsDuO3zpRVbNeqwLM+r6HtayEbTn+M/V7n2pj9yR3k2IRhe/ytlfPGWbr8gKXZ82rKJJ8hrubHXquESKGHKMhkX3+X4hDI5BUY6YTp4hVZ9QjDhh56PO6RaUL7iwFkDbV3lQh9Ko8+F9wPL86F6dPxVB33zBu9vXPiD8xg0bZt4pK3xddrJ+3n6MixwGVI6mJ6PQWexRMyjqRNiekO6egZbBa2EESr2iWo6XBVwLpgBPu/ArOypGnyYf2uzDVlKkeQ6MslJb/Wog6nWwSafvhI7p98DM3SirZNVxOskCgG5Syk49pWQyvyLSG6eiE/XEEIkanU4ZHBI2l6M7/tAjzq87yQKtBVOAdlx/U9hp69fc7i/f6o2bMdgxO6Ln/8AI+ELkXirz+6Yk19ywsf2ErJJ15dv0Hw3kP59ooJIQ5EXiKBREv0qf4/IKBN5a5sc6b8AxFAZQ4+7VskBrYRRgM4efHNdPVK99G1d20rN35gRRIxojwuQHhVvm0ECahZk3yipb3b1yugn7DkcFhTOJavz7Ufj3WQMOHvUkE595G97S/9SnnspvLVQwuCAKsOsOXz2k1sFj4e/9et9+XT8HwXraVlC++scaaJ8QEuPQBiKF2nzk+o16o6yydfVmvTNLeWffllY82/WLHVb3j4QGAgbmBPwIHNmfSC6k+gW1VHY+YoGCwQVRAKts/I7/i7zCx13eB32TOMAVVie7XyetXYwZEnv+7x2m5lRZpevJu6T32c74aq8Enu9LT2H3aWURD7BApE4KqREAFl4pQ6N9TE6UBVgPWwF2+/2v7Gdmfu9Jxy5LvE2AQDEDYF7e72PcNFqpdEKoi6jx7GtP1mW/ktZiLVQM7Wc50eO82PEUfiQ+bglIiSi9QgThmZPukhPIvAlFDnzpGaNnycNcD98CdOlNk6qdekNHb/a9q3ZeRS8i3NRz/ueQANz7zj3r2/Nkla+rTtLP2e9wSV/68DI4X1Lf5VE46mlTIp4e8m5lSkj3ANpY22ySh7kelgLsev5Xn2M7/rn074HvS5j2xES3z+/7GGBO4P7/OeUwv/eWaSN5LNYaV3mLBHc56G/ady0SJOLP5imgX/LIMQIPDOe5ilIPOeRhWoGHpQBJmzdF6daDvuKj1xzta+okq5f+9l8oQdxaGPDXN21sPyVbybruFP2a7fLfm+xwcVPQX7aylH6wiTeRC2eLaQBDGjB5YGbJMIaHsR6yAjz9nG/sbd9g3+RTdb3nD5SvHAhHBIF+mWadQwIdDtK5wFDvs2rf62QrW49+hKWFol/vHxeZ2y3BISG30JFC3/IxuJR60xEyZuh02MFn193lIa6HrABtSm+Mnn0v5ZAI6WkqGz9jx9e4TNuE5DHx/e4TrND5rus36G2ylS3UCczyvabqHGZWexSQ0b+niMXRQfpRWoHqAaLTy3nhcysi5ZPlIa6HpAC7nf/tvey7PV97/+7ovri/nysBT8w+b2JKZ5C6wxrceP2G4QWyla4rrU5gUv8w7vcmvUzaCT0G0B5QrX2yFMVTn0rF1+0tRx10Tt1VHsJ6SApgqvkOXlqz9OZ93g6XueBuTrUZ3ugkE3B6N2ZsvV628lVKeqsJ/PYQbO1BMloG6f9COSI99GmEHiH2DSe1yw+JLvegFWC3c795rH2PZ85H+Nzkp3mnnFgA7S2CM99lbjiLyLtu3jhzs2zl65pNhIePd6vIWeSx3QPwyT2rKMAC6ZXDrUWh9eV8pANfeFb3oLuIHpQC7PaB27czQZ8kfbmHbrzptTac2aSzd+6NgW7MwwNuvOFH7dmytriuPkX/0nbyf58YTHSM+OXQ5jJl8dtc+2JSYAg8zi2CoUxn7nNuXScPYj0oBUh3/ehUU4Dt/CJJGuMRwqeT8ZCc05Q8JtDa7/YeBu7HrbS/sVIInku1BipvtvTu2720kSyVwIJK/7v1WQAPkN49aPYiAoKHnWe68qDAoQesALuf/a1DzNQfrnEJ96B3iX/h3gWEQvS1TvVaQPyL4tj6ppstD5a19WPrig16V0r6KmePz+WE/Xi73nrWcKGTZlNOpXVmkWME8oYD3zM+4IF+7gNSgF3P/vvHaGo2O9IXs/rw4cU5/iHcOh/Z6/2V9rO3XHc/deMpwz+StfUT11Un6xX2u73N+wTCIQRjPk+AoqpBLvXk0GNBJ9nWfnpKunC/M+t2D+QzH5ACpLTte0zoj+jr+hOWTwR7kzBVJKqA4RgmfX38cl9eNzP4bVlbP3Ndc4paNF8/3Y+vqz04EEa1BqhWoz5QQggsE6eAiqvu1NT8Bw/k8/5VBXjGef94sgl174B3g9OvTuvQPv9v+tw+LtGqEcUG5afoPbXJx/2kyVxr6/7rnlk9zn65b/aXK6mBEYE1Ij0M7FDAxLW6BegtAWcnH3rAWflN/9pn/UwFeMbZtx1pn3Is0jz3+OnHzTyDkmZyqn7wemQA6uQwu0362yupsWO5162b9W4r9h1tP999fUjImxQNtDqXGvrlq10eOTqRsmsEWu83Pv/08c+cN/hTFeAXLvj+swynPcXn1nlw57P44pItHoHw2MlQ5j506blM7vfffv3G9tOyth7Uuvokvcl+xldWZ9Pyucrp5U4Zj7JKPC9hbSXSQpYJFHMKS2ouPOC0usdP+5yfqAB7nfW9HevYkKXq19hQ6SP+voffmftzp+gBIR+qKzIZ0f4nFvQ9IF+0tu6/rt2oViHVN0gI2EWs8zZj0INkghjHtQmDgu2zj9fbo4+94Nz69J/0GfdTgKdf8A8z41TOsp2/vQ93SJOALwX0gzyfY9Em5t8HMIv2p2T+99c3zrZvlrX1sJYFhe+3X/S9zhvQCUHUU8QoElZ3A95u5jEA2cR4jaxieVQ3qh9//ln37fIvz38/BRjmbTeacHdRvxyKTzOYTOjsGzxjztv8NE8i8ifNS66/e/3g1Wtgz8KsqzfqSfar/vm8KloUjSZUrAlHAOY/96kCHmKPklhaH5PzzMf2O+PeJ88/948pwO7nfu+1dp4X9P36cyXc8PN9e4rtfA5JdFQiUj6fiGXf7JZG7zp2a2H3LNUqP2fxQK2XTCB1DUKxhP/v/QOvdetTapxvGGUYtxCPLbrNH7/gvPqo/rwTBXjGed99Sar12JTdfysbuuaBPrUHdeOafdmtfp92+ChX+UI7GhyxZePP/ZOsrQVdW16n4+s2pZfZb/0RH0MoPmY5iDUlgkWohiOJdZI8OIeAdDN0mT5lNKof7M9LBdj9vO/+vJn635F50C4vt+bYs6d6gftjaYxCg1ol7aHg+rnxbHvcls16r6ytRVvXbpQT7Mf+ryWQv0m/TfVYoMcI6iRejw3KodRBRy+y1z5nVlLJKNE9zvnuf1Zpd+E4zppav1ZaavyyN7j8cfLh/pxmmxoQ/7y3G3OvWYr6xI2bhquum2ea1787vf4nkzGE6FPxhReviLjPh/JUz8ty9ate+iVL2W4AyKBQBBmKAAABz0lEQVSW0qWD057nfv9gixSePJmEToDHyV2xuwPdE3cJ3t0agQcYSXLamvCXfm05Rd9uEnu5/d3Z22WvCdQJ5wKrBJWoTyMDKBKOpG/Lsdi9L07Fx7NUb1t1dy8e+TulI9yChPl3RbnN1OFlN67A6R2rZV23UT9h2/nfmuAv87qBOJtIHCGMUEDnEwqqxLQ9HpwONMc+eHwP5CT1qfUMAznQMtpXe2BHo0JR9LPjHw0OvX7jcNX18K20BULtlk36Ytu6bKmr4smZz6rsiVg1rrLugWENK15qeVxKRX4g/XV4Yh6v7/ZGYqaJxmQLDLIe2Sk2m8k/EXi1rK2pWYYavtekvI9J97oejO8zAwdjomYvfqFbTx7SDRbqDy7WCYQTbL15/Xq80p7DfFeUlF960ykzH5W1NZXrulP1lus26QtN4q83z30bc7ri81l6BNE7jv3aRqrj8ynoZ5157y8Vya+xgP9pHvmLD/RRvdmcyZaayiU3bVi/aDPr19bCr0MvqDO33yvHm7SfbfnBk+yppxqwvz2ajs0EXG253Xuu2UBrMbeeeXp9dE2jnUvN99y6cf23ZG2t+qWytrbq9fDbw9fWil5rCrCVrzUF2MrXPwMAAP//z9dnYQAAAAZJREFUAwCDZN+FnSK/OAAAAABJRU5ErkJggg==", t2 = (t) => {
	let r = e(3), i;
	r[0] === Symbol.for("react.memo_cache_sentinel") ? (i = /* @__PURE__ */ n("image", {
		href: e2,
		width: "128",
		height: "128"
	}), r[0] = i) : i = r[0];
	let a;
	return r[1] === t ? a = r[2] : (a = /* @__PURE__ */ n("svg", {
		...t,
		viewBox: "0 0 128 128",
		fill: "none",
		children: i
	}), r[1] = t, r[2] = a), a;
}, n2 = (t) => {
	let r = e(9), i, a;
	r[0] === t ? (i = r[1], a = r[2]) : ({className: i, ...a} = t, r[0] = t, r[1] = i, r[2] = a);
	let o;
	r[3] === i ? o = r[4] : (o = D$("fill-black dark:fill-white", i), r[3] = i, r[4] = o);
	let s;
	r[5] === Symbol.for("react.memo_cache_sentinel") ? (s = /* @__PURE__ */ n("path", { d: "M568.003 115.821L517.278 27.9661C507.183 10.4816 489.084 0.0227367 468.894 0.0227367C448.727 0.0227367 430.674 10.4361 420.556 27.8752L343.251 161.749H242.755C236.23 161.749 230.386 158.384 227.135 152.745C223.861 147.106 223.861 140.376 227.135 134.715L277.861 46.8603C281.112 41.2216 286.955 37.8338 293.481 37.8338C300.006 37.8338 305.827 41.1988 309.101 46.8603L312.125 52.0897C313.353 54.2042 315.604 55.5002 318.036 55.5002C320.469 55.5002 322.743 54.1815 323.948 52.067L337.385 28.5118C338.795 26.0335 338.522 22.9413 336.703 20.7586C325.699 7.57131 309.874 0 293.322 0C292.662 0 292.003 0 291.321 0.0454733C272.04 0.75031 254.76 11.1864 245.074 27.9434L200.215 105.657L155.81 29.1484C145.465 11.2092 126.594 0.0227367 106.608 0.0227367C105.949 0.0227367 105.289 0.0227367 104.607 0.06821C85.3265 0.773047 68.0467 11.2092 58.3608 27.9661L7.65806 115.821C-6.25678 139.899 -0.868187 168.82 21.05 187.759C29.8945 195.422 41.6039 199.628 54.0181 199.628H148.648C151.081 199.628 153.332 198.332 154.56 196.217L168.52 172.026C169.748 169.911 169.748 167.319 168.52 165.205C167.292 163.09 165.041 161.794 162.608 161.794H56.0417C49.5163 161.794 43.6729 158.429 40.4216 152.79C37.1475 147.152 37.1475 140.422 40.4216 134.76L91.1471 46.9057C94.3985 41.2671 100.242 37.8793 106.767 37.8793C113.293 37.8793 119.113 41.2443 122.387 46.9057L194.826 172.526C195.031 172.89 195.258 173.208 195.531 173.526C198.76 178.665 202.83 183.485 207.786 187.782C216.631 195.444 228.34 199.651 240.754 199.651H321.424L315.581 209.769C314.353 211.883 314.353 214.475 315.581 216.59C316.809 218.704 319.059 220 321.492 220H349.436C351.868 220 354.119 218.704 355.347 216.59L364.396 200.901L367.17 196.468C367.17 196.468 367.261 196.331 367.284 196.263L453.274 46.9285C456.525 41.2898 462.369 37.902 468.894 37.902C475.42 37.902 481.263 41.2671 484.514 46.9285L535.24 134.783C538.491 140.422 538.514 147.174 535.24 152.813C531.988 158.452 526.145 161.84 519.62 161.84H418.669C416.236 161.84 413.985 163.136 412.757 165.25L398.774 189.442C397.546 191.556 397.546 194.148 398.774 196.263C400.002 198.377 402.253 199.673 404.686 199.673H518.21C539.81 199.673 559.295 188.237 569.026 169.843C578.053 152.79 577.666 132.623 567.981 115.843L568.003 115.821Z" }), r[5] = s) : s = r[5];
	let c;
	return r[6] !== a || r[7] !== o ? (c = /* @__PURE__ */ n("svg", {
		...a,
		viewBox: "0 0 576 220",
		fill: "none",
		className: o,
		children: s
	}), r[6] = a, r[7] = o, r[8] = c) : c = r[8], c;
};
// ../../apps/web/src/components/chat/ProviderPackageIcon.tsx
function r2(t) {
	let i = e(24), a, o, s;
	i[0] === t ? (a = i[1], o = i[2], s = i[3]) : ({icon: o, className: a, ...s} = t, i[0] = t, i[1] = a, i[2] = o, i[3] = s);
	let c = y(), l = o.viewBox, u;
	i[4] === a ? u = i[5] : (u = D$("fill-(--icon-light) dark:fill-(--icon-dark)", a), i[4] = a, i[5] = u);
	let d;
	i[6] !== o.fill.dark || i[7] !== o.fill.light ? (d = {
		"--icon-light": o.fill.light,
		"--icon-dark": o.fill.dark
	}, i[6] = o.fill.dark, i[7] = o.fill.light, i[8] = d) : d = i[8];
	let f = d, p;
	i[9] !== c || i[10] !== o.paths ? (p = o.paths.some(a2) ? /* @__PURE__ */ n("defs", { children: o.paths.map((e, t) => e.gradient ? /* @__PURE__ */ n("linearGradient", {
		id: `${c}-${t}`,
		x1: e.gradient.x1,
		y1: e.gradient.y1,
		x2: e.gradient.x2,
		y2: e.gradient.y2,
		gradientUnits: "userSpaceOnUse",
		children: e.gradient.stops.map(i2)
	}, e.d) : null) }) : null, i[9] = c, i[10] = o.paths, i[11] = p) : p = i[11];
	let m;
	if (i[12] !== c || i[13] !== o.paths) {
		let e;
		i[15] === c ? e = i[16] : (e = (e, t) => /* @__PURE__ */ n("path", {
			d: e.d,
			fillRule: e.fillRule,
			fill: e.gradient ? `url(#${c}-${t})` : void 0,
			"data-icon-detail": e.fill ? !0 : void 0,
			className: e.fill ? "fill-(--path-light) dark:fill-(--path-dark)" : void 0,
			style: e.fill ? {
				"--path-light": e.fill.light,
				"--path-dark": e.fill.dark
			} : void 0
		}, e.d), i[15] = c, i[16] = e), m = o.paths.map(e), i[12] = c, i[13] = o.paths, i[14] = m;
	} else m = i[14];
	let h;
	return i[17] !== o.viewBox || i[18] !== s || i[19] !== u || i[20] !== f || i[21] !== p || i[22] !== m ? (h = /* @__PURE__ */ r("svg", {
		...s,
		viewBox: l,
		fill: "none",
		"data-provider-package-icon": !0,
		className: u,
		style: f,
		children: [p, m]
	}), i[17] = o.viewBox, i[18] = s, i[19] = u, i[20] = f, i[21] = p, i[22] = m, i[23] = h) : h = i[23], h;
}
function i2(e) {
	return /* @__PURE__ */ n("stop", {
		offset: e.offset,
		stopColor: e.color
	}, e.offset);
}
function a2(e) {
	return e.gradient;
}
// ../../apps/web/src/components/settings/AcpRegistryIcon.tsx
var o2 = "t3-acp-registry-icons-v1", s2 = 524288, c2 = /* @__PURE__ */ new Map();
async function l2(e) {
	if (!e.ok || e.redirected) throw Error("ACP registry icon request failed.");
	let t = e.headers.get("content-type")?.split(";", 1)[0]?.trim() ?? "";
	if (!t.startsWith("image/")) throw Error("ACP registry icon was not an image.");
	let n = Number(e.headers.get("content-length"));
	if (Number.isFinite(n) && n > s2) throw Error("ACP registry icon was too large.");
	let r = await e.arrayBuffer();
	if (r.byteLength > s2) throw Error("ACP registry icon was too large.");
	return new Blob([r], { type: t });
}
function u2(e) {
	if (sR(e) !== e) return Promise.reject(/* @__PURE__ */ Error("ACP registry icon URL was not allowed."));
	let t = c2.get(e);
	if (t) return t;
	let n = (async () => {
		let t = null;
		if (typeof caches < "u") try {
			t = await caches.open(o2);
		} catch {}
		if (t !== null) try {
			let n = await t.match(e);
			if (n) return await l2(n);
		} catch {}
		let n = await fetch(e, {
			credentials: "omit",
			redirect: "error",
			referrerPolicy: "no-referrer"
		}), r = n.clone(), i = await l2(n);
		return await t?.put(e, r).catch(() => void 0), i;
	})();
	return c2.set(e, n), n.then(() => c2.delete(e), () => c2.delete(e)), n;
}
var d2 = EX((e) => sX((t) => {
	let n = !1, r = null;
	return t.addFinalizer(() => {
		n = !0, r !== null && URL.revokeObjectURL(r);
	}), CO(() => u2(e).then((t) => n ? e : (r = URL.createObjectURL(t), r), () => e));
}).pipe(OX(`acp-registry-icon:${e}`))), f2 = sX(pY());
function p2(t) {
	let i = e(18), { icon: a, className: o, fallbackClassName: s } = t, c = y(), l = sR(a), u = wY(JX(l === null ? f2 : d2(l)), m2), [d, f] = C(null), p = u !== null && d?.source === u ? d.status : "loading", m;
	i[0] === o ? m = i[1] : (m = D$("relative flex size-8 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-muted text-muted-foreground", o), i[0] = o, i[1] = m);
	let h, g;
	i[2] === Symbol.for("react.memo_cache_sentinel") ? (h = /* @__PURE__ */ n("feFlood", { floodColor: "currentColor" }), g = /* @__PURE__ */ n("feComposite", {
		in2: "SourceAlpha",
		operator: "in"
	}), i[2] = h, i[3] = g) : (h = i[2], g = i[3]);
	let _;
	i[4] === c ? _ = i[5] : (_ = /* @__PURE__ */ n("svg", {
		"aria-hidden": !0,
		className: "pointer-events-none absolute size-0",
		focusable: "false",
		children: /* @__PURE__ */ n("defs", { children: /* @__PURE__ */ r("filter", {
			id: c,
			colorInterpolationFilters: "sRGB",
			children: [h, g]
		}) })
	}), i[4] = c, i[5] = _);
	let v;
	i[6] !== s || i[7] !== p ? (v = p === "loaded" ? null : /* @__PURE__ */ n(n2, {
		className: D$("size-4", s),
		"data-slot": "acp-icon-fallback"
	}), i[6] = s, i[7] = p, i[8] = v) : v = i[8];
	let b;
	i[9] !== c || i[10] !== u || i[11] !== p ? (b = u !== null && p !== "failed" ? /* @__PURE__ */ n("img", {
		alt: "",
		className: D$("size-full object-contain", p !== "loaded" && "invisible absolute inset-0"),
		style: { filter: `url(#${c})` },
		decoding: "async",
		referrerPolicy: "no-referrer",
		src: u,
		onError: () => f({
			source: u,
			status: "failed"
		}),
		onLoad: () => f({
			source: u,
			status: "loaded"
		})
	}) : null, i[9] = c, i[10] = u, i[11] = p, i[12] = b) : b = i[12];
	let x;
	return i[13] !== m || i[14] !== _ || i[15] !== v || i[16] !== b ? (x = /* @__PURE__ */ r("span", {
		"aria-hidden": !0,
		className: m,
		children: [
			_,
			v,
			b
		]
	}), i[13] = m, i[14] = _, i[15] = v, i[16] = b, i[17] = x) : x = i[17], x;
}
function m2() {
	return null;
}
// ../../apps/web/src/components/chat/ProviderInstanceIcon.tsx
var h2 = {
	[OL.make("codex")]: Y0,
	[OL.make("claudeAgent")]: X0,
	[OL.make("antigravity")]: t2,
	[OL.make("openai")]: Y0,
	[OL.make("anthropic")]: $0,
	[OL.make("openrouter")]: Z0,
	[OL.make("ollama")]: Q0
};
OL.make("codex"), OL.make("claudeAgent"), OL.make("antigravity"), OL.make("openai"), OL.make("anthropic"), OL.make("openrouter"), OL.make("ollama"), OL.make("claudeAgent"), OL.make("antigravity");
function g2(e) {
	return e.driverKind === "acpRegistry" ? sR(e.iconUrl ?? null) ?? oR(e.agentId?.trim() || null) : null;
}
var _2 = p(function(t) {
	let i = e(42), a = h2[t.driverKind] ?? null, o = TZ.get(t.driverKind)?.icon, s = t.indicatorBackground ?? "var(--card)", c, l;
	i[0] === t.accentColor ? (c = i[1], l = i[2]) : (c = y$(t.accentColor), l = c ? {
		"--provider-accent": c,
		"--provider-accent-foreground": b$(c)
	} : void 0, i[0] = t.accentColor, i[1] = c, i[2] = l);
	let u = l, d = t.badgeContent ?? "initials", f, p, m, h, g;
	if (i[3] !== a || i[4] !== c || i[5] !== u || i[6] !== s || i[7] !== o || i[8] !== t.acpRegistryAgentId || i[9] !== t.acpRegistryIconUrl || i[10] !== t.badgeClassName || i[11] !== t.className || i[12] !== t.displayName || i[13] !== t.driverKind || i[14] !== t.iconClassName || i[15] !== t.size) {
		let e = D$(t.size === "compact" && "size-3.5", t.iconClassName), l = t.driverKind === "acpRegistry";
		f = t.driverKind === "openaiCompatible";
		let d;
		i[21] !== t.acpRegistryAgentId || i[22] !== t.acpRegistryIconUrl || i[23] !== t.driverKind ? (d = g2({
			driverKind: t.driverKind,
			agentId: t.acpRegistryAgentId,
			iconUrl: t.acpRegistryIconUrl
		}), i[21] = t.acpRegistryAgentId, i[22] = t.acpRegistryIconUrl, i[23] = t.driverKind, i[24] = d) : d = i[24];
		let _ = d;
		i[25] === t.className ? p = i[26] : (p = D$("relative isolate z-30 inline-flex shrink-0 items-center justify-center overflow-visible", t.className), i[25] = t.className, i[26] = p), m = u, h = c, g = l && (t.displayName === "Atum" || t.displayName === "Atum (delegated)") ? /* @__PURE__ */ n("img", {
			src: "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCA2NCA2NCIgd2lkdGg9IjY0IiBoZWlnaHQ9IjY0Ij4KICA8IS0tIFRoZSBlY2xpcHNlIGluc2V0IGluIGl0cyBkYXJrIHRpbGUsIGFzIEF0dW0ncyBhZ2VudCBwaWNrZXIgZHJhd3MgaXQgKGF0dW0tZGVza3RvcCBCcmFuZE1hcmsgaW5zZXQpLiAtLT4KICA8ZGVmcz4KICAgIDxyYWRpYWxHcmFkaWVudCBpZD0iYXR1bS1oYWxvIj4KICAgICAgPHN0b3Agb2Zmc2V0PSI1OCUiIHN0b3AtY29sb3I9IiNFRkVFRUEiIHN0b3Atb3BhY2l0eT0iMCIgLz4KICAgICAgPHN0b3Agb2Zmc2V0PSI3OCUiIHN0b3AtY29sb3I9IiNFRkVFRUEiIHN0b3Atb3BhY2l0eT0iLjI4IiAvPgogICAgICA8c3RvcCBvZmZzZXQ9IjEwMCUiIHN0b3AtY29sb3I9IiNFRkVFRUEiIHN0b3Atb3BhY2l0eT0iMCIgLz4KICAgIDwvcmFkaWFsR3JhZGllbnQ+CiAgPC9kZWZzPgogIDxyZWN0IHg9IjAuOCIgeT0iMC44IiB3aWR0aD0iNjIuNCIgaGVpZ2h0PSI2Mi40IiByeD0iMTQuNiIgZmlsbD0iIzE0MTMxMSIgc3Ryb2tlPSIjRkZGRkZGIiBzdHJva2Utb3BhY2l0eT0iLjE0IiBzdHJva2Utd2lkdGg9IjEuNiIgLz4KICA8ZyB0cmFuc2Zvcm09InRyYW5zbGF0ZSgxMS41MiAxMS41Mikgc2NhbGUoMC42NCkiPgogICAgPGNpcmNsZSBjeD0iMzIiIGN5PSIzMiIgcj0iMzIiIGZpbGw9InVybCgjYXR1bS1oYWxvKSIgLz4KICAgIDxjaXJjbGUgY3g9IjMyIiBjeT0iMzIiIHI9IjI4LjUiIGZpbGw9IiNFRkVFRUEiIC8+CiAgICA8Y2lyY2xlIGN4PSIyOS41IiBjeT0iMzQuNSIgcj0iMjUuNSIgZmlsbD0iIzE0MTMxMSIgLz4KICAgIDxjaXJjbGUgY3g9IjQ5LjUiIGN5PSIxNC41IiByPSI0LjgiIGZpbGw9IiNFRkVFRUEiIC8+CiAgPC9nPgo8L3N2Zz4K",
			alt: "",
			className: D$("size-5", e)
		}) : l ? /* @__PURE__ */ n(p2, {
			className: D$("size-5 rounded-none bg-transparent", e),
			fallbackClassName: "size-full",
			icon: _
		}) : f ? /* @__PURE__ */ r("span", {
			className: D$("@container relative flex size-5 shrink-0 items-center justify-center rounded-md border bg-card text-4xs font-semibold leading-none text-foreground", e),
			"aria-hidden": !0,
			children: [
				Array.from(v$(t.displayName))[0],
				/* @__PURE__ */ n("span", {
					className: "@max-[1.1rem]:hidden",
					children: Array.from(v$(t.displayName)).slice(1).join("")
				}),
				/* @__PURE__ */ n("span", {
					className: D$("pointer-events-none absolute right-[-0.3125rem] bottom-[-0.3125rem] z-10 flex size-3 items-center justify-center rounded-full border bg-card text-foreground shadow-sm @max-[1.1rem]:hidden", t.badgeClassName),
					style: { borderColor: s },
					children: /* @__PURE__ */ n(Y0, { className: "size-2" })
				})
			]
		}) : o ? /* @__PURE__ */ n(r2, {
			icon: o,
			className: D$("size-5 shrink-0", e),
			"aria-hidden": !0
		}) : a ? /* @__PURE__ */ n(a, {
			className: D$("size-5 shrink-0", e),
			"aria-hidden": !0
		}) : /* @__PURE__ */ n("span", {
			className: D$("text-3xs font-semibold leading-none", e),
			children: v$(t.displayName)
		}), i[3] = a, i[4] = c, i[5] = u, i[6] = s, i[7] = o, i[8] = t.acpRegistryAgentId, i[9] = t.acpRegistryIconUrl, i[10] = t.badgeClassName, i[11] = t.className, i[12] = t.displayName, i[13] = t.driverKind, i[14] = t.iconClassName, i[15] = t.size, i[16] = f, i[17] = p, i[18] = m, i[19] = h, i[20] = g;
	} else f = i[16], p = i[17], m = i[18], h = i[19], g = i[20];
	let _;
	i[27] !== c || i[28] !== d || i[29] !== s || i[30] !== f || i[31] !== t.badgeClassName || i[32] !== t.displayName || i[33] !== t.showBadge || i[34] !== t.size ? (_ = f ? null : t.showBadge ? /* @__PURE__ */ n("span", {
		className: D$("pointer-events-none absolute right-0 bottom-0 z-10 flex h-3.5 min-w-3.5 items-center justify-center rounded-full border px-0.5 text-4xs font-semibold leading-none shadow-sm", c ? "bg-(--provider-accent) text-(--provider-accent-foreground)" : "bg-card text-muted-foreground", t.size === "compact" && "right-[-0.1875rem] bottom-[-0.1875rem] h-3 min-w-3 px-0.5 text-5xs", t.badgeClassName),
		style: { borderColor: s },
		"aria-hidden": !0,
		children: d === "initials" ? v$(t.displayName) : null
	}) : null, i[27] = c, i[28] = d, i[29] = s, i[30] = f, i[31] = t.badgeClassName, i[32] = t.displayName, i[33] = t.showBadge, i[34] = t.size, i[35] = _) : _ = i[35];
	let v;
	return i[36] !== p || i[37] !== m || i[38] !== h || i[39] !== g || i[40] !== _ ? (v = /* @__PURE__ */ r("span", {
		className: p,
		style: m,
		"data-provider-accent-color": h,
		children: [g, _]
	}), i[36] = p, i[37] = m, i[38] = h, i[39] = g, i[40] = _, i[41] = v) : v = i[41], v;
}), v2 = p(function(t) {
	let i = e(89), a = Ns(), o, s, c, l;
	if (i[0] !== t.name || i[1] !== t.slug || i[2] !== t.subProvider) {
		let e = {
			slug: t.slug,
			name: t.name,
			subProvider: t.subProvider
		};
		l = "flex min-w-0 flex-1 items-center gap-2 text-left", o = "min-w-0 truncate text-sm font-normal leading-snug", s = (t) => {
			let n = t.currentTarget;
			n.title = n.scrollWidth > n.clientWidth ? Z$(e) : "";
		}, c = Z$(e), i[0] = t.name, i[1] = t.slug, i[2] = t.subProvider, i[3] = o, i[4] = s, i[5] = c, i[6] = l;
	} else o = i[3], s = i[4], c = i[5], l = i[6];
	let u;
	i[7] === t.providerDisplayName ? u = i[8] : (u = /* @__PURE__ */ r("span", {
		className: "sr-only",
		children: [", ", t.providerDisplayName]
	}), i[7] = t.providerDisplayName, i[8] = u);
	let d;
	i[9] !== o || i[10] !== s || i[11] !== c || i[12] !== u ? (d = /* @__PURE__ */ r("div", {
		className: o,
		onPointerEnter: s,
		children: [c, u]
	}), i[9] = o, i[10] = s, i[11] = c, i[12] = u, i[13] = d) : d = i[13];
	let f;
	i[14] === t.isSelected ? f = i[15] : (f = t.isSelected ? /* @__PURE__ */ n(gl, {
		className: "size-3.5 shrink-0",
		"aria-hidden": "true"
	}) : null, i[14] = t.isSelected, i[15] = f);
	let p;
	i[16] === t.subProvider ? p = i[17] : (p = t.subProvider ? /* @__PURE__ */ n("span", {
		className: "min-w-0 shrink truncate text-xs text-muted-foreground/70",
		children: t.subProvider
	}) : null, i[16] = t.subProvider, i[17] = p);
	let m;
	i[18] !== a || i[19] !== t.showNewBadge ? (m = t.showNewBadge ? /* @__PURE__ */ n("span", {
		className: "shrink-0 rounded border border-update/35 bg-update/15 px-0.5 py-px text-3xs font-bold uppercase leading-none tracking-wide text-update-foreground",
		"aria-label": a("New model"),
		children: a("New", { $context: "badge on a newly added model" })
	}) : null, i[18] = a, i[19] = t.showNewBadge, i[20] = m) : m = i[20];
	let h;
	i[21] === t.unavailable ? h = i[22] : (h = t.unavailable ? /* @__PURE__ */ n(XQ, {
		variant: "outline",
		size: "sm",
		children: /* @__PURE__ */ n(bc, {
			context: "badge on a model that cannot be selected",
			children: "Unavailable"
		})
	}) : null, i[21] = t.unavailable, i[22] = h);
	let g;
	i[23] !== l || i[24] !== d || i[25] !== f || i[26] !== p || i[27] !== m || i[28] !== h ? (g = /* @__PURE__ */ r("div", {
		className: l,
		children: [
			d,
			f,
			p,
			m,
			h
		]
	}), i[23] = l, i[24] = d, i[25] = f, i[26] = p, i[27] = m, i[28] = h, i[29] = g) : g = i[29];
	let _ = g, v = t.index, y;
	i[30] !== t.instanceId || i[31] !== t.slug ? (y = q0(t.instanceId, t.slug), i[30] = t.instanceId, i[31] = t.slug, i[32] = y) : y = i[32];
	let b = !!t.disabledReason, x = t.disabledReason && "data-disabled:pointer-events-auto data-disabled:cursor-not-allowed", S;
	i[33] === x ? S = i[34] : (S = D$("group relative w-full !min-w-0 max-w-full cursor-pointer", x), i[33] = x, i[34] = S);
	let C;
	i[35] !== t.acpRegistryAgentId || i[36] !== t.acpRegistryIconUrl || i[37] !== t.driverKind || i[38] !== t.providerAccentColor || i[39] !== t.providerDisplayName || i[40] !== t.showInstanceBadge ? (C = /* @__PURE__ */ n(_2, {
		driverKind: t.driverKind,
		displayName: t.providerDisplayName,
		accentColor: t.providerAccentColor,
		acpRegistryAgentId: t.acpRegistryAgentId,
		acpRegistryIconUrl: t.acpRegistryIconUrl,
		showBadge: t.showInstanceBadge,
		className: "size-4",
		iconClassName: "size-4",
		indicatorBackground: "var(--popover)",
		badgeClassName: "right-[-0.125rem] bottom-[-0.125rem] h-3 min-w-3 px-0.5 text-5xs"
	}), i[35] = t.acpRegistryAgentId, i[36] = t.acpRegistryIconUrl, i[37] = t.driverKind, i[38] = t.providerAccentColor, i[39] = t.providerDisplayName, i[40] = t.showInstanceBadge, i[41] = C) : C = i[41];
	let w;
	i[42] !== _ || i[43] !== t.subtitle ? (w = t.subtitle === void 0 || t.subtitle === null ? _ : /* @__PURE__ */ r("div", {
		className: "flex min-w-0 flex-1 flex-col text-left",
		children: [_, /* @__PURE__ */ n("div", {
			"data-model-row-subtitle": !0,
			className: "min-w-0 truncate text-xs text-muted-foreground",
			children: t.subtitle
		})]
	}), i[42] = _, i[43] = t.subtitle, i[44] = w) : w = i[44];
	let T = t.trailing, E;
	i[45] === t ? E = i[46] : (E = (e) => {
		e.stopPropagation(), t.onToggleFavorite(t.instanceId, t.slug);
	}, i[45] = t, i[46] = E);
	let D = !!t.disabledReason, O;
	i[47] !== a || i[48] !== t.isFavorite ? (O = t.isFavorite ? a("Remove from favorites") : a("Add to favorites"), i[47] = a, i[48] = t.isFavorite, i[49] = O) : O = i[49];
	let k = t.isFavorite && "fill-current text-warning", ee = (!t.isFavorite || t.favoriteStarOnHover) && "opacity-0 group-hover:opacity-100 group-data-highlighted:opacity-100 in-focus-visible:opacity-100 pointer-coarse:opacity-100", A;
	i[50] !== k || i[51] !== ee ? (A = D$("size-3.5 sm:size-3", k, ee), i[50] = k, i[51] = ee, i[52] = A) : A = i[52];
	let j;
	i[53] === A ? j = i[54] : (j = /* @__PURE__ */ n(yl, { className: A }), i[53] = A, i[54] = j);
	let M;
	i[55] !== E || i[56] !== D || i[57] !== O || i[58] !== j ? (M = /* @__PURE__ */ n(z$, { render: /* @__PURE__ */ n(kQ, {
		size: "icon-xs",
		variant: "ghost-muted",
		onClick: E,
		onKeyDown: y2,
		disabled: D,
		"aria-label": O,
		children: j
	}) }), i[55] = E, i[56] = D, i[57] = O, i[58] = j, i[59] = M) : M = i[59];
	let te;
	i[60] !== a || i[61] !== t.isFavorite ? (te = t.isFavorite ? a("Remove from favorites") : a("Add to favorites"), i[60] = a, i[61] = t.isFavorite, i[62] = te) : te = i[62];
	let N;
	i[63] === te ? N = i[64] : (N = /* @__PURE__ */ n(V$, {
		side: "top",
		align: "center",
		children: te
	}), i[63] = te, i[64] = N);
	let P;
	i[65] !== M || i[66] !== N ? (P = /* @__PURE__ */ r(R$, { children: [M, N] }), i[65] = M, i[66] = N, i[67] = P) : P = i[67];
	let ne;
	i[68] === t.jumpLabel ? ne = i[69] : (ne = t.jumpLabel ? /* @__PURE__ */ n(G0, { children: t.jumpLabel }) : null, i[68] = t.jumpLabel, i[69] = ne);
	let re;
	i[70] !== t.trailing || i[71] !== P || i[72] !== ne ? (re = /* @__PURE__ */ r("div", {
		className: "flex shrink-0 items-center gap-1.5",
		children: [
			T,
			P,
			ne
		]
	}), i[70] = t.trailing, i[71] = P, i[72] = ne, i[73] = re) : re = i[73];
	let ie;
	i[74] !== t.index || i[75] !== y || i[76] !== b || i[77] !== S || i[78] !== C || i[79] !== w || i[80] !== re ? (ie = /* @__PURE__ */ r(V0, {
		hideIndicator: !0,
		selectedFill: !1,
		index: v,
		value: y,
		disabled: b,
		className: S,
		children: [
			C,
			w,
			re
		]
	}), i[74] = t.index, i[75] = y, i[76] = b, i[77] = S, i[78] = C, i[79] = w, i[80] = re, i[81] = ie) : ie = i[81];
	let ae = ie;
	if (!t.disabledReason) return ae;
	let oe;
	i[82] === ae ? oe = i[83] : (oe = /* @__PURE__ */ n(z$, { render: ae }), i[82] = ae, i[83] = oe);
	let F;
	i[84] === t.disabledReason ? F = i[85] : (F = /* @__PURE__ */ n(V$, {
		side: "left",
		align: "center",
		children: t.disabledReason
	}), i[84] = t.disabledReason, i[85] = F);
	let se;
	return i[86] !== oe || i[87] !== F ? (se = /* @__PURE__ */ r(R$, { children: [oe, F] }), i[86] = oe, i[87] = F, i[88] = se) : se = i[88], se;
});
function y2(e) {
	e.stopPropagation();
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/internals/composite/root/useCompositeRoot.mjs
function b2(e) {
	let { loopFocus: t = !0, orientation: n = "both", grid: r, onLoop: a, direction: o, highlightedIndex: s, onHighlightedIndexChange: c, rootRef: l, enableHomeAndEndKeys: u = !1, stopEventPropagation: d, disabledIndices: f, modifierKeys: p = Ml } = e, [m, h] = i.useState(0), g = r != null, _ = i.useRef(null), v = qd(_, l), y = i.useRef([]), b = i.useRef(!1), x = i.useRef(null), S = s ?? m, C = L((e, t = !1) => {
		if (x.current = y.current[e] ?? null, (c ?? h)(e), t) {
			let t = y.current[e];
			qZ(_.current, t, o, n);
		}
	}), w = L((e) => {
		if (e.size === 0) return;
		if (b.current) {
			let e = y.current, t = e.indexOf(x.current);
			if (t === -1) {
				let t = e[S];
				!t || Yf(e, S, f) ? C(x2(e, f)) : x.current = t;
			} else t !== S && C(t);
			return;
		}
		b.current = !0;
		let t = Array.from(e.keys()), r = t.find((e) => e?.hasAttribute("data-composite-item-active")) ?? null, i = r ? e.get(r)?.index ?? -1 : -1;
		if (i !== -1) C(i);
		else if (Yf(t, S, f)) {
			let e = qf(t, { disabledIndices: f });
			Uf(t, e) || C(e);
		}
		qZ(_.current, r, o, n);
	});
	I(() => {
		if (f == null || s != null || !b.current) return;
		let e = y.current;
		if (Yf(e, S, f)) {
			let t = qf(e, { disabledIndices: f });
			Uf(e, t) || C(t);
		}
	}, [
		f,
		s,
		S,
		y,
		C
	]);
	let T = L((e, t, n) => a ? a(e, t, n, y) : n), E = L((e) => {
		let i = e.key === "Home" || e.key === "End";
		if (!UZ.has(e.key) || !u && i || S2(e, p) || !_.current) return;
		let s = o === "rtl", c = s ? VZ : HZ, l = s ? HZ : VZ, m = n === "vertical" ? BZ : c, h = n === "vertical" ? zZ : l, v = Fu(e.nativeEvent);
		if (v != null && KZ(v) && !pQ(v)) {
			let t = v.selectionStart, n = v.selectionEnd, r = v.value;
			if (t == null || e.shiftKey || t !== n || e.key !== h && t < r.length || e.key !== m && t > 0) return;
		}
		let b = S, x = Wf(y, f), w = Gf(y, f);
		r != null && (b = r({
			disabledIndices: f,
			elementsRef: y,
			event: e,
			highlightedIndex: S,
			loopFocus: t,
			maxIndex: w,
			minIndex: x,
			onLoop: T,
			orientation: n,
			rtl: s
		}));
		let E = n !== "vertical" && e.key === c || n !== "horizontal" && e.key === "ArrowDown", D = n !== "vertical" && e.key === l || n !== "horizontal" && e.key === "ArrowUp";
		u && (e.key === "Home" ? b = x : e.key === "End" && (b = w)), b === S && (E || D) && (t && b === w && E ? (b = x, a && (b = a(e, S, b, y))) : t && b === x && D ? (b = w, a && (b = a(e, S, b, y))) : b = qf(y.current, {
			startingIndex: b,
			decrement: D,
			disabledIndices: f
		})), b !== S && !Uf(y.current, b) && (d && e.stopPropagation(), (g || i || E || D) && e.preventDefault(), C(b, !0), queueMicrotask(() => {
			y.current[b]?.focus();
		}));
	});
	return {
		props: {
			ref: v,
			onFocus(e) {
				let t = _.current, n = Fu(e.nativeEvent);
				t && n != null && KZ(n) && n.setSelectionRange(0, n.value.length);
			},
			onKeyDown: E
		},
		highlightedIndex: S,
		onHighlightedIndexChange: C,
		elementsRef: y,
		onMapChange: w,
		relayKeyboardEvent: E
	};
}
function x2(e, t) {
	let n = -1;
	for (let r = 0; r < e.length; r += 1) {
		let i = e[r];
		if (i && !Yf(e, r, t)) {
			if (i.hasAttribute("data-composite-item-active")) return r;
			n === -1 && (n = r);
		}
	}
	return Math.max(n, 0);
}
function S2(e, t) {
	for (let n of WZ) if (!t.includes(n) && e.getModifierState(n)) return !0;
	return !1;
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/internals/composite/root/CompositeRoot.mjs
function C2(e) {
	let { render: t, className: r, style: a, refs: o = Ml, props: s = Ml, state: c = Nl, stateAttributesMapping: l, highlightedIndex: u, onHighlightedIndexChange: d, orientation: f, grid: p, loopFocus: m, onLoop: h, enableHomeAndEndKeys: g, onMapChange: _, stopEventPropagation: v = !0, rootRef: y, disabledIndices: b, modifierKeys: x, highlightItemOnHover: S = !1, tag: C = "div", ...w } = e, { props: T, highlightedIndex: E, onHighlightedIndexChange: D, elementsRef: O, onMapChange: k, relayKeyboardEvent: ee } = b2({
		grid: p,
		loopFocus: m,
		onLoop: h,
		orientation: f,
		highlightedIndex: u,
		onHighlightedIndexChange: d,
		rootRef: y,
		stopEventPropagation: v,
		enableHomeAndEndKeys: g,
		direction: Fg(),
		disabledIndices: b,
		modifierKeys: x
	}), A = Op(C, e, {
		state: c,
		ref: o,
		props: [
			T,
			...s,
			w
		],
		stateAttributesMapping: l
	}), j = i.useMemo(() => ({
		highlightedIndex: E,
		onHighlightedIndexChange: D,
		highlightItemOnHover: S,
		relayKeyboardEvent: ee
	}), [
		E,
		D,
		S,
		ee
	]);
	return /*#__PURE__*/ n(DZ.Provider, {
		value: j,
		children: /*#__PURE__*/ n(XZ, {
			elementsRef: O,
			onMapChange: (e) => {
				_?.(e), k(e);
			},
			children: A
		})
	});
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/toolbar/root/ToolbarRoot.mjs
var w2 = /*#__PURE__*/ i.forwardRef(function(e, t) {
	let { disabled: r = !1, loopFocus: a, orientation: o = "horizontal", className: s, render: c, style: l, ...u } = e, [d, f] = i.useState(() => /* @__PURE__ */ new Map()), p = i.useMemo(() => {
		let e = [];
		for (let t of d.values()) t.disabled && !t.focusableWhenDisabled && e.push(t.index);
		return e;
	}, [d]), m = i.useMemo(() => ({
		disabled: r,
		orientation: o
	}), [r, o]), h = {
		disabled: r,
		orientation: o
	}, g = {
		"aria-orientation": o,
		role: "toolbar"
	};
	return /*#__PURE__*/ n(LZ.Provider, {
		value: m,
		children: /*#__PURE__*/ n(C2, {
			render: c,
			className: s,
			style: l,
			state: h,
			refs: [t],
			props: [g, u],
			disabledIndices: p,
			loopFocus: a,
			onMapChange: f,
			orientation: o
		})
	});
}), T2 = /*#__PURE__*/ i.createContext(void 0);
function E2() {
	return i.useContext(T2);
}
// ../../node_modules/.pnpm/@base-ui+react@1.9.0_@date-fns+tz@1.5.0_@types+react@19.3.0_date-fns@4.4.0_react-dom@19.3.0_react@19.3.0__react@19.3.0/node_modules/@base-ui/react/toolbar/button/ToolbarButton.mjs
var D2 = /*#__PURE__*/ i.forwardRef(function(e, t) {
	let { className: r, disabled: a = !1, focusableWhenDisabled: o = !0, render: s, nativeButton: c, style: l, ...u } = e, { disabled: d, orientation: f } = RZ(), p = E2(), m = d || (p?.disabled ?? !1) || a, h = i.useMemo(() => ({
		disabled: m,
		focusableWhenDisabled: o
	}), [m, o]), { getButtonProps: g, buttonRef: _ } = jZ({
		disabled: m,
		focusableWhenDisabled: o,
		native: c
	});
	return /*#__PURE__*/ n(fQ, {
		tag: "button",
		render: s,
		className: r,
		style: l,
		metadata: h,
		state: {
			disabled: m,
			orientation: f,
			focusable: o
		},
		refs: [t, _],
		props: [
			u,
			s ? { disabled: m } : Nl,
			g
		]
	});
});
// ../../apps/web/src/components/chat/ModelPickerSidebar.tsx
function O2(e, t) {
	let n = e.displayName;
	if (!e.enabled && e.isAvailable || e.status === "disabled") return t(hs("{label}: Disabled in settings.", { label: n }));
	if (e.status === "ready" && e.isAvailable) return n;
	let r = e.snapshot.message?.trim();
	return t(r ? e.status === "error" ? hs("{label}: Unavailable. {message}", {
		label: n,
		message: r
	}) : e.status === "warning" ? hs("{label}: Limited. {message}", {
		label: n,
		message: r
	}) : hs("{label}: Not ready. {message}", {
		label: n,
		message: r
	}) : e.status === "error" ? hs("{label}: Unavailable.", { label: n }) : e.status === "warning" ? hs("{label}: Limited.", { label: n }) : hs("{label}: Not ready.", { label: n }));
}
var k2 = "left", A2 = 8, j2 = p(function(i) {
	let a = e(32), o = Ps(), s;
	a[0] === i ? s = a[1] : (s = (e) => {
		i.onSelectInstance(e);
	}, a[0] = i, a[1] = s);
	let c = s, l = i.showFavorites ?? !0, [u, d] = C(null), f = S(null), [p, m] = C(null), h;
	a[2] === i.selectedInstanceId ? h = a[3] : (h = () => {
		let e = f.current;
		if (!e) return;
		let t = Array.from(e.querySelectorAll("[data-model-picker-provider]")).find((e) => e.dataset.modelPickerProvider === i.selectedInstanceId);
		m(t ? t.offsetTop + t.offsetHeight / 2 - 10 : null);
	}, a[2] = i.selectedInstanceId, a[3] = h);
	let g;
	a[4] !== i.instanceEntries || a[5] !== i.selectedInstanceId || a[6] !== l ? (g = [
		i.instanceEntries,
		i.selectedInstanceId,
		l
	], a[4] = i.instanceEntries, a[5] = i.selectedInstanceId, a[6] = l, a[7] = g) : g = a[7], b(h, g);
	let _;
	a[8] === o ? _ = a[9] : (_ = o(hs("Providers")), a[8] = o, a[9] = _);
	let v;
	a[10] === i ? v = a[11] : (v = (e) => {
		e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.key === "ArrowRight" && (e.preventDefault(), i.onFocusSearch());
	}, a[10] = i, a[11] = v);
	let y;
	a[12] === p ? y = a[13] : (y = p === null ? null : /* @__PURE__ */ n("div", {
		"data-model-picker-selected-indicator": "true",
		className: "pointer-events-none absolute right-1 z-10 h-5 w-0.75 rounded-full bg-primary transition-[top] duration-200 ease-out",
		style: { top: p }
	}), a[12] = p, a[13] = y);
	let x;
	a[14] !== c || a[15] !== o || a[16] !== i.selectedInstanceId || a[17] !== l ? (x = l ? /* @__PURE__ */ r(t, { children: [/* @__PURE__ */ n("div", {
		className: "relative w-full",
		"data-model-picker-provider": "favorites",
		children: /* @__PURE__ */ r(R$, { children: [/* @__PURE__ */ n(z$, { render: /* @__PURE__ */ n(D2, {
			className: D$("relative isolate flex w-full cursor-pointer aspect-square items-center justify-center rounded-md transition-colors hover:bg-foreground/10 focus-visible:bg-foreground/10 focus-visible:outline-none"),
			onClick: () => c("favorites"),
			type: "button",
			"aria-label": o(hs("Favorites")),
			"aria-pressed": i.selectedInstanceId === "favorites",
			children: /* @__PURE__ */ n(yl, {
				className: "size-5 fill-current shrink-0",
				"aria-hidden": !0
			})
		}) }), /* @__PURE__ */ n(V$, {
			side: k2,
			sideOffset: A2,
			align: "center",
			children: /* @__PURE__ */ n(bc, { children: "Favorites" })
		})] })
	}), /* @__PURE__ */ n("div", {
		className: "border-b border-border/70",
		"aria-hidden": "true"
	})] }) : null, a[14] = c, a[15] = o, a[16] = i.selectedInstanceId, a[17] = l, a[18] = x) : x = a[18];
	let w;
	a[19] !== c || a[20] !== u || a[21] !== o || a[22] !== i ? (w = i.instanceEntries.map((e) => {
		let t = !w$(e), a = i.disabledInstanceIds?.has(e.instanceId) ?? !1, s = i.selectableUnavailableInstanceIds?.has(e.instanceId) ?? !1, l = t && !s || a, f = i.selectedInstanceId === e.instanceId, p = u === e.instanceId, m = S$(e, i.instanceEntries), h = t ? O2(e, o) : a ? i.getDisabledInstanceTooltip?.(e) ?? e.displayName : e.displayName, g = /* @__PURE__ */ n(D2, {
			className: D$("relative isolate flex w-full cursor-pointer aspect-square items-center justify-center rounded-md transition-colors hover:bg-foreground/10 focus-visible:bg-foreground/10 focus-visible:outline-none", l && "opacity-50 cursor-not-allowed hover:bg-transparent"),
			"data-provider-accent-color": e.accentColor,
			onClick: () => !l && c(e.instanceId),
			onMouseEnter: () => d(e.instanceId),
			onMouseLeave: () => d((t) => t === e.instanceId ? null : t),
			onFocus: () => d(e.instanceId),
			onBlur: () => d((t) => t === e.instanceId ? null : t),
			disabled: l,
			focusableWhenDisabled: !l,
			"aria-pressed": f,
			type: "button",
			"aria-label": t || a ? h : e.displayName,
			children: /* @__PURE__ */ n(_2, {
				driverKind: e.driverKind,
				displayName: e.displayName,
				accentColor: e.accentColor,
				acpRegistryAgentId: e.acpRegistryAgentId,
				acpRegistryIconUrl: e.acpRegistryIconUrl,
				showBadge: m,
				className: "size-6 z-30",
				iconClassName: "size-5",
				indicatorBackground: p && !l ? "var(--muted)" : f ? "var(--background)" : "color-mix(in oklab, var(--muted) 30%, transparent)",
				...e.accentColor ? { badgeClassName: "h-3 min-w-3 px-0.5 text-5xs" } : {}
			})
		}), _ = l ? /* @__PURE__ */ n("span", {
			className: "relative block w-full",
			children: g
		}) : g;
		return /* @__PURE__ */ n("div", {
			className: "relative w-full",
			"data-model-picker-provider": e.instanceId,
			children: /* @__PURE__ */ r(R$, { children: [/* @__PURE__ */ n(z$, { render: _ }), /* @__PURE__ */ n(V$, {
				side: k2,
				sideOffset: A2,
				align: "center",
				children: h
			})] })
		}, e.instanceId);
	}), a[19] = c, a[20] = u, a[21] = o, a[22] = i, a[23] = w) : w = a[23];
	let T;
	a[24] !== y || a[25] !== x || a[26] !== w ? (T = /* @__PURE__ */ n("div", {
		className: "h-full overflow-y-auto overscroll-contain [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
		children: /* @__PURE__ */ r("div", {
			ref: f,
			className: "relative flex min-h-full flex-col gap-1 p-1",
			children: [
				y,
				x,
				w
			]
		})
	}), a[24] = y, a[25] = x, a[26] = w, a[27] = T) : T = a[27];
	let E;
	return a[28] !== _ || a[29] !== v || a[30] !== T ? (E = /* @__PURE__ */ n(w2, {
		className: "w-11 shrink-0 overflow-hidden bg-muted/30",
		"data-model-picker-sidebar": "true",
		"aria-label": _,
		orientation: "vertical",
		onKeyDown: v,
		children: T
	}), a[28] = _, a[29] = v, a[30] = T, a[31] = E) : E = a[31], E;
}), M2 = {
	vi: {
		"2f77cc3105ddd7f8": "Nhà cung cấp",
		"4314e052a3524c51": "Yêu thích",
		"3b205a1c17c06fbd": "Yêu thích",
		b16ecc66f9dc0600: "{label}: Đã tắt trong cài đặt.",
		a2a2f2c9350c53c9: "{label}: Không khả dụng. {message}",
		"089043f7a037d2df": "{label}: Bị giới hạn. {message}",
		"265b9bcb1e4d29de": "{label}: Chưa sẵn sàng. {message}",
		bd84801775a23a37: "{label}: Không khả dụng.",
		ae0ce3cad2ae99ef: "{label}: Bị giới hạn.",
		afe27891aab8cf37: "{label}: Chưa sẵn sàng.",
		"60a0764e22592973": "Mô hình mới",
		"67daabe2b2e6e200": "Mới",
		"5c07d8f2e865bc06": "Không khả dụng",
		c87cfa43e7dd640d: "Bỏ khỏi yêu thích",
		"45fd74f7e1c728ba": "Thêm vào yêu thích",
		f59314a884aae1ff: "Mặc định",
		"1ed68d1bf9db2d7a": "Không có mức suy luận"
	},
	"zh-Hant": {
		"2f77cc3105ddd7f8": "提供者",
		"4314e052a3524c51": "收藏",
		"3b205a1c17c06fbd": "收藏",
		b16ecc66f9dc0600: "{label}：已在設定中停用。",
		a2a2f2c9350c53c9: "{label}：無法使用。{message}",
		"089043f7a037d2df": "{label}：受限。{message}",
		"265b9bcb1e4d29de": "{label}：尚未就緒。{message}",
		bd84801775a23a37: "{label}：無法使用。",
		ae0ce3cad2ae99ef: "{label}：受限。",
		afe27891aab8cf37: "{label}：尚未就緒。",
		"60a0764e22592973": "新模型",
		"67daabe2b2e6e200": "新",
		"5c07d8f2e865bc06": "無法使用",
		c87cfa43e7dd640d: "取消收藏",
		"45fd74f7e1c728ba": "加入收藏",
		f59314a884aae1ff: "預設",
		"1ed68d1bf9db2d7a": "沒有可選的推理強度"
	}
}, N2 = {
	en: {
		searchModels: "Search models...",
		effort: "Effort",
		options: "Options",
		on: "On",
		off: "Off"
	},
	vi: {
		searchModels: "Tìm mô hình...",
		effort: "Mức suy luận",
		options: "Tùy chọn",
		on: "Bật",
		off: "Tắt"
	},
	"zh-Hant": {
		searchModels: "搜尋模型...",
		effort: "推理強度",
		options: "選項",
		on: "開啟",
		off: "關閉"
	}
}, P2 = "en", F2 = M2, I2 = (e) => {
	let t = (e ?? P2).toLowerCase(), n = Object.keys(F2).find((e) => e.toLowerCase() === t);
	if (n) return n;
	if (/^zh-(hant|tw|hk|mo)\b/.test(t) && "zh-Hant" in F2) return "zh-Hant";
	let r = t.split("-")[0];
	return Object.keys(F2).find((e) => e.toLowerCase() === r) ?? P2;
}, L2 = !1;
function R2(e) {
	L2 || (L2 = !0, fl({
		defaultLocale: P2,
		locales: [P2, ...Object.keys(F2)],
		locale: e,
		loadTranslations: async (e) => F2[e] ?? {},
		cacheExpiryTime: null
	}));
}
var z2 = (t) => {
	let r = e(11), i;
	r[0] === t.locale ? i = r[1] : (i = I2(t.locale), R2(i), r[0] = t.locale, r[1] = i);
	let a;
	r[2] === i ? a = r[3] : (a = F2[i] ?? {}, r[2] = i, r[3] = a);
	let o;
	r[4] !== i || r[5] !== a ? (o = { [i]: a }, r[4] = i, r[5] = a, r[6] = o) : o = r[6];
	let s;
	return r[7] !== i || r[8] !== t.children || r[9] !== o ? (s = /* @__PURE__ */ n(pl, {
		locale: i,
		translations: o,
		children: t.children
	}), r[7] = i, r[8] = t.children, r[9] = o, r[10] = s) : s = r[10], s;
}, B2 = (e) => {
	let t = I2(e);
	return t in N2 ? N2[t] : N2.en;
}, V2 = j2, H2 = v2, U2 = _2, W2 = q$, G2 = G$, K2 = K$, q2 = L0, J2 = z0, Y2 = U0, X2 = H0, Z2 = "1970-01-01T00:00:00.000Z", Q2 = (e) => T$(e.map((e) => ({
	instanceId: e.instanceId,
	driver: e.driver,
	...e.displayName ? { displayName: e.displayName } : {},
	...e.accentColor ? { accentColor: e.accentColor } : {},
	...e.iconUrl ? { iconUrl: e.iconUrl } : {},
	...e.message ? { message: e.message } : {},
	enabled: e.enabled ?? !0,
	installed: e.installed ?? !0,
	version: null,
	status: e.status,
	auth: { status: e.signedIn === !1 ? "unauthenticated" : "authenticated" },
	checkedAt: Z2,
	models: e.models.map((e) => ({
		slug: e.slug,
		name: e.name,
		...e.subProvider ? { subProvider: e.subProvider } : {},
		isCustom: !1,
		capabilities: null
	})),
	slashCommands: [],
	skills: []
}))), $2 = (e, t) => S$(e, t), e4 = (e, t) => q0(e, t), t4 = J0;
export { q2 as Combobox, X2 as ComboboxEmpty, Y2 as ComboboxList, J2 as ComboboxSearchInput, W2 as ComposerEffortColumnView, G2 as EffortLevelRows, H2 as ModelListRow, V2 as ModelPickerSidebar, K2 as NoEffortRow, z2 as PickerKitI18nProvider, U2 as ProviderInstanceIcon, e4 as modelPickerModelKey, t4 as parseModelPickerModelKey, B2 as pickerKitWords, Q2 as pickerProviderEntries, I2 as resolvePickerKitLocale, $2 as showInstanceBadge };
