// Writes a ZIP (a Buffer) into a folder, with the project's own reader: `tar` opens a ZIP on Windows and macOS only.
// Every name is checked before anything is written, so nothing can land outside the folder.
const fs = require('fs');
const path = require('path');
const { readZip } = require('./zip');

function unpackZip(buffer, folder) {
    const root = path.resolve(folder);
    const files = readZip(buffer).map(entry => {
        const name = entry.name.replace(/\\/g, '/');
        const target = path.resolve(root, name);
        // A colon is a drive or a second stream of a file on Windows.
        if (/[:\0]/.test(name) || !target.startsWith(root + path.sep)) throw new Error(`Unsafe name in the ZIP: ${entry.name}`);
        return { target, data: entry.data };
    });
    fs.mkdirSync(root, { recursive: true });
    for (const { target, data } of files) {
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, data);
    }
    return files.length;
}

module.exports = { unpackZip };
