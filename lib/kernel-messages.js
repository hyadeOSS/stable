// The kernel writes its errors in English. An answer without a code gets one here, so that the page can show it in
// the person's language: hyadeOSI18n.kernel() looks up "kernel.<CODE>" in desktop/assets/locales.
// A new error message belongs in this list, and its translation in the locale files.
const MESSAGES = Object.freeze({
  APP_ENDPOINT: "This app is not allowed to use this endpoint.",
  OTHER_ORIGIN: "Requests from other origins are not allowed.",
  NO_POWER: "Computer power controls are not available on this system.",
  UNKNOWN_ACTION: "Unknown action.",
  POWER_DENIED: "This account may not turn the computer off. Add the user to the \"operator\" group.",
  SHELL_SHUTDOWN: "Shutdown is only available to the trusted Electron shell",
  SHELL_REBOOT: "Kernel reboot is only available to the trusted Electron shell",
  VOLUME_RANGE: "volume must be a number from 0 to 100.",
  VOLUME_WINDOWS: "Setting the volume is not available on Windows yet.",
  VOLUME_UNAVAILABLE: "Setting the volume is not available on this system.",
  MISSING_TARGET: "Missing target",
  BT_TARGET: "Invalid Bluetooth target.",
  NO_FILE: "No file uploaded",
  ENABLED_BOOLEAN: "`enabled` must be boolean.",
  NEED_PASSWORD_FIRST: "Set an account password first.",
  BAD_CREDENTIALS: "Invalid credentials file.",
  UNKNOWN_UNLOCK: "Unknown unlock method.",
  NEED_EMAIL: "Verify your email in Settings first.",
  BAD_CHANNEL: "Invalid channel",
  BAD_EMAIL: "Invalid email address.",
  UNKNOWN_DOC_VERSION: "Unknown document version.",
  EMAIL_NOT_OWNER: "This email is not the verified email of this system.",
  STATS_BOOLEAN: "anonymousStats must be true or false.",
  CITY_MISSING: "City missing",
  CITY_NOT_FOUND: "City not found",
  WEATHER_DOWN: "Weather service not reachable",
  USERNAME_LENGTH: "Username must be 1-50 characters.",
  NEED_NAME_PASSWORD: "Enter a user name and a password.",
  UNKNOWN_ACCOUNT: "Unknown account.",
  ADMIN_NO_LIMITS: "Administrators have no limits. Make the account standard first.",
  GUEST_FIXED: "The guest account cannot be changed: turn it off and on instead.",
  OWNER_ADMIN: "The owner account is always an administrator. Change its name from your account page.",
  KEEP_ADMIN: "Keep at least one administrator.",
  OWNER_PASSWORD: "Change the owner's password from its own account.",
  GUEST_NO_PASSWORD: "The guest account has no password.",
  SIGN_IN: "Sign in first.",
  NOT_HYADE_BACKUP: "This is not a hyadeOS backup.",
  OWNER_KEEP: "The owner account cannot be removed.",
  GUEST_TURN_OFF: "Turn the guest account off instead.",
  SELF_REMOVE: "You cannot remove the account you are using.",
  BAD_APP_ID: "Invalid app ID",
  BAD_APP_ID_CHARS: "Invalid app ID (use letters, digits, - and _)",
  WALLPAPER_TYPE: "Choose an MP4, WebM or GIF file.",
  BAD_IMAGE: "The selected file is not a valid PNG or JPEG image",
  CATALOG_DOWN: "Failed to fetch remote catalog",
  UNKNOWN_APP: "Unknown app",
  NOT_GITHUB: "Not a GitHub repository",
  MISSING_FIELDS: "Missing required fields",
  ID_CHARS: "The ID can only use letters, digits, - and _",
  BAD_APP_LINK: "Use an https github.com repository or raw .html link",
  GITHUB_ONLY: "Only https github.com repository URLs are allowed.",
  DOWNLOAD_FAILED: "Download failed",
  INSTALL_FAILED: "Installation failed during download: {reason}",
  RESERVED_ID: "This ID is reserved",
  HOME_ONLY_APPS: "Apps can only be installed from your home partition",
  NO_SUCH_PATH: "{path}: no such file or directory",
  NO_INDEX: "{path} has no index.html",
  INSTALL_FOLDER: "Choose a folder that is not the app's own install folder",
  NEED_HTML: "Choose a folder with an index.html, or an .html file",
  COPY_APP: "Could not copy the app: {reason}",
  EVENT_TITLE: "Title is required.",
  EVENT_DATE: "Invalid date.",
  EVENT_END: "End date must be after the start date.",
  EVENT_REPEAT_END: "The repeat end date must be after the start date.",
  EVENT_START_TIME: "Invalid start time.",
  EVENT_END_TIME: "Invalid end time.",
  EVENT_TIME_ORDER: "End time must be after the start time.",
  EVENT_NOT_FOUND: "Event not found.",
  BAD_ICS: "This is not a valid .ics calendar file.",
  RULES_BOOLEAN: "enabled must be a boolean",
  RULES_ARRAY: "rules must be an array",
  RULE_NOT_FOUND: "Rule not found",
  BATTERY_LEVEL: "Invalid battery level",
  STARTUP_APP: "Startup app is not installed",
  RULE_TRIGGER: "Trigger does not match this rule",
  BAD_VM: "Invalid VM ID.",
  NEED_VM: "Valid Virtual Machine ID is required.",
  UNZIP_FAILED: "Failed to extract zip file. Check the console for details.",
  PORT_USED: "Port {port} is already used by hyadeOS or another sandbox.",
  NO_DISK_SNAPSHOT: "This sandbox has no disk to snapshot.",
  SNAPSHOT_FAILED: "Couldn't take the snapshot: {reason}",
  BAD_ID: "Invalid ID.",
  SHUT_DOWN_FIRST: "Shut down the sandbox before restoring a snapshot.",
  NO_SNAPSHOT: "That snapshot doesn't exist anymore.",
  RESTORE_FAILED: "Couldn't restore the snapshot: {reason}",
  NO_DISK: "This sandbox has no disk.",
  EXPORT_FAILED: "Couldn't export the disk.",
  UPDATE_SERVER_404: "Server unreachable (404/500)",
  ROLLED_BACK_VERSION: "Version {version} was rolled back because it did not start. Waiting for a fixed release.",
  UPDATE_SERVER_DOWN: "Update server not reachable",
  UPDATER_BUSY: "updater is busy",
  NO_STAGED_UPDATE: "No downloaded update is waiting to be installed",
  UPDATE_RUNNING: "Another system update is already in progress",
  BAD_KEY: "Invalid key (1-512 printable characters).",
  KEY_EXISTS: "Key already in the keyring.",
  KEYRING_FULL: "The keyring is full ({max} keys).",
  KEY_NOT_FOUND: "Key not found.",
  TRACK_NOT_FOUND: "Track not found",
  NOTES_LIST: "Expected a list of notes.",
  NOTES_SAVE: "Could not save notes.",
  REMOTE_DISABLED: "Remote execution is disabled: no password is configured.",
  REMOTE_PASSWORD: "Unauthorized: Invalid password",
  ACCESS_DENIED: "Access denied",
  DIR_NOT_FOUND: "Directory not found",
  NOT_A_DIR: "Path is not a directory",
  CONFIRM_FOLDER: "Directory removal requires recursive confirmation",
  BAD_DESTINATION: "Invalid destination or file name",
  NOTHING_TO_COPY: "Nothing to copy or move",
  FILE_MISSING: "File not found",
  SEARCH_HOME: "Search works inside your home folders",
  OUTSIDE_HOME: "Reading file content outside the home area is not allowed.",
  IS_A_DIR: "Target is a directory",
  ACCOUNT_GONE: "This account no longer exists. Sign in again.",
  NAME_RULES: "Names can be 1-32 letters, numbers, spaces, dots, dashes or underscores.",
  NAME_USED: "Another account already has this name.",
  MISSING_SETTING: "Missing setting.",
  SETTING_BOOLEAN: "{setting} must be true or false.",
  POWER_MODE: "powerMode must be one of: {modes}.",
  USE_SET_VOLUME: "The volume is set with /api/system/set-volume.",
  UNKNOWN_SETTING: "Unknown setting: {setting}.",
  APP_NOT_INSTALLED: "App not installed",
  PERMISSIONS_LIST: "grantedPermissions must be a list",
});

// Errors the kernel writes with their code already on them.
const CODED = Object.freeze({
  PASSWORD_LOCKED: "Too many wrong password attempts. Try again in {seconds} seconds.",
  PASSWORD_REQUIRED: "Enter the account password to confirm.",
  WRONG_PASSWORD: "Incorrect password.",
  PASSWORD_TOO_SHORT: "Use a password of at least {min} characters.",
  ADMIN_ONLY: "Only an administrator can do this.",
  NEED_IMAGE: "Choose a PNG or JPEG image.",
  BT_FAILED: "The Bluetooth device did not answer. Check that it is on and near this computer.",
  NOT_A_BACKUP: "This file is not a hyadeOS settings backup. Nothing was changed.",
  TOO_LARGE: "The file is larger than {mb} MB.",
  BUILT_IN_APP: "\"{app}\" is a built-in app and cannot be replaced",
  OLDER_VERSION: "Version {version} is older than the one installed.",
  NOTES_UNREADABLE: "Your notes could not be read. They were not changed.",
  DISK_FULL: "There is no space left on the disk.",
  FILE_REFUSED: "The system does not allow this on the file.",
  FILE_BUSY: "The file is in use by another program.",
  NOT_FOUND: "The file or folder was not found.",
  INTERNAL: "Something went wrong inside hyadeOS. The details are in its log.",
  READ_ONLY: "This folder is read-only.",
  BAD_NAME: "This name cannot be used.",
  NAME_TAKEN: "A file or folder with this name already exists.",
  INTO_ITSELF: "A folder cannot be placed inside itself",
  NO_ROUTE: "This function does not exist in this version of hyadeOS.",
  FILE_TOO_LARGE: "The file is too large.",
  BAD_REQUEST: "The request could not be read.",
  OUTSIDE_HOURS: "This account can sign in from {from} to {to}.",
  NO_VOLUME: "No program here can set the volume (wpctl, pactl or amixer).",
});

const escape = text => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const TEMPLATES = Object.entries(MESSAGES).filter(([, text]) => /\{\w+\}/.test(text)).map(([code, text]) => ({
  code,
  names: [...text.matchAll(/\{(\w+)\}/g)].map(match => match[1]),
  pattern: new RegExp("^" + text.split(/\{\w+\}/).map(escape).join("([\\s\\S]+?)") + "$")
}));
const EXACT = new Map(Object.entries(MESSAGES).filter(([, text]) => !/\{\w+\}/.test(text)).map(([code, text]) => [text, code]));

function codeFor(message) {
  if (EXACT.has(message)) return { code: EXACT.get(message) };
  for (const { code, names, pattern } of TEMPLATES) {
    const found = message.match(pattern);
    if (found) return { code, params: Object.fromEntries(names.map((name, i) => [name, found[i + 1]])) };
  }
  return null;
}

// Express middleware: every refused request says which message it is.
function codedErrors(req, res, next) {
  const json = res.json;
  res.json = function (body) {
    const failed = body && typeof body.error === "string" && !body.code && (body.success === false || this.statusCode >= 400);
    const found = failed && codeFor(body.error);
    return json.call(this, found ? { ...body, ...found } : body);
  };
  next();
}

module.exports = { MESSAGES, CODED, codeFor, codedErrors };
