// Files that earlier releases shipped and this one no longer has. An update made by an older version leaves them on
// disk; server.js removes them once. Later releases find removed files by comparing lists (system-files.json).
module.exports = [
  "desktop/assets/back.png",
  "desktop/assets/login.png",
  "desktop/assets/next.png",
  "desktop/assets/oobewp.png",
  "splash/desktop/assets/icons/stars.png"
];
