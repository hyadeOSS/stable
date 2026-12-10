#!/usr/bin/env node
// Scramjet's scramjet.js uses the regular expression "modifiers" syntax (?i:url), new in 2025.
// The WebKit in the FreeBSD shell (surf) rejects it with "Invalid regular expression: unrecognized
// character after (?", so the whole script fails to run. `(?i:url)` and `[uU][rR][lL]` match the same
// text, so the file is patched when it is copied from npm (see desktop/assets/vendor/scramjet/README.md).
//
// The same WebKit cannot transfer a ReadableStream through postMessage (DataCloneError: "The object can not
// be cloned."). The controller hands every response body that Scramjet does not rewrite (pictures, fonts,
// downloads, fetch() answers) to the service worker as a transferred stream, so those requests failed with
// "Internal Service Worker Error" while pages, styles and scripts (rewritten text) loaded. patchController()
// reads the body into an ArrayBuffer first, only when the browser cannot transfer streams (others keep streaming).
//
//   node tools/patch-scramjet.js [path/to/scramjet.js]     patches scramjet.js and controller.api.js in place,
//                                                           safe to run again
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const MODIFIER_GROUP = /\(\?[imsx-]+:/;

function patchScramjet(source) {
  return source.split("(?i:url)").join("[uU][rR][lL]");
}

// True when the browser can transfer a ReadableStream (tested once, in the page).
const CAN_STREAM = 'globalThis.$sjCanStream===void 0&&(globalThis.$sjCanStream=(()=>{try{let a=new ReadableStream,c=new MessageChannel;c.port1.postMessage(a,[a]);c.port1.close();c.port2.close();return!0}catch{return!1}})());';
const BODY_FIX = "(async b=>(b instanceof ReadableStream&&!globalThis.$sjCanStream?await new Response(b).arrayBuffer():b))";

const RESPONSE_OLD = "return[{body:s.body,status:s.status,statusText:s.statusText,headers:s.headers.toRawHeaders()},s.body instanceof ReadableStream||s.body instanceof ArrayBuffer?[s.body]:[]]";
const RESPONSE_NEW = "let hb=await " + BODY_FIX + "(s.body);return[{body:hb,status:s.status,statusText:s.statusText,headers:s.headers.toRawHeaders()},hb instanceof ReadableStream||hb instanceof ArrayBuffer?[hb]:[]]";
const REMOTE_OLD = "let s=await this.transport.request(new URL(e),t,r,o,void 0);return[s,[s.body]]";
const REMOTE_NEW = "let s=await this.transport.request(new URL(e),t,r,o,void 0);s={...s,body:await " + BODY_FIX + "(s.body)};return[s,[s.body]]";
const REQUEST_OLD = "request:async e=>{let t=new URL(e.rawUrl).pathname,";
const REQUEST_NEW = "request:async e=>{" + CAN_STREAM + "let t=new URL(e.rawUrl).pathname,";

function patchController(source) {
  if (source.includes("$sjCanStream")) return source;
  for (const old of [RESPONSE_OLD, REMOTE_OLD, REQUEST_OLD]) {
    if (!source.includes(old)) throw new Error("controller.api.js is not the expected version: cannot patch");
  }
  return source.split(RESPONSE_OLD).join(RESPONSE_NEW).split(REMOTE_OLD).join(REMOTE_NEW).split(REQUEST_OLD).join(REQUEST_NEW);
}

module.exports = { patchScramjet, patchController, MODIFIER_GROUP };

if (require.main === module) {
  const file = process.argv[2] || path.join(__dirname, "..", "desktop", "assets", "vendor", "scramjet", "scramjet.js");
  const before = fs.readFileSync(file, "utf8");
  const after = patchScramjet(before);
  if (MODIFIER_GROUP.test(after)) {
    console.error("scramjet.js still has a regular expression modifier group: patch it by hand.");
    process.exit(1);
  }
  if (after !== before) fs.writeFileSync(file, after);
  console.log(after === before ? "already patched" : "patched");
  const controller = path.join(path.dirname(file), "controller.api.js");
  if (fs.existsSync(controller)) {
    const c0 = fs.readFileSync(controller, "utf8");
    const c1 = patchController(c0);
    if (c1 !== c0) fs.writeFileSync(controller, c1);
    console.log("controller.api.js " + (c1 === c0 ? "already patched" : "patched"));
  }
}
