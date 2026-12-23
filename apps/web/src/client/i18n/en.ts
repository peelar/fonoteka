import { pluralOf } from "./plural.js";

const plural = pluralOf("en-GB");

const YEAR_WORDS = [
  "Two",
  "Three",
  "Four",
  "Five",
  "Six",
  "Seven",
  "Eight",
  "Nine",
  "Ten",
];

export const en = {
  app: {
    account: (name: string) => `${name}'s account`,
    accountSettings: "Account",
    dictionary: "Dictionary",
    goToNotes: "Go to your notes",
    importRecordings: "Import recordings",
    notFound: "This page doesn't exist.",
    record: "Record",
    recordNote: "Record a note",
    search: "Search",
    searchNotes: "Search notes",
    serverDown:
      "Fonoteka's server didn't answer. Check the connection and reload the page.",
    settings: "Settings",
    signOut: "Sign out",
    somethingWentWrong: "Something went wrong showing this page.",
    tags: "Tags",
  },
  audience: {
    collection: {
      description: "Everyone in this workspace can listen",
      label: "Shared collection",
      menuLabel: "Share to collection",
      short: "Shared",
    },
    link: {
      description: "Anyone you send it to can listen, no account needed",
      descriptionOn:
        "On. Pick it again for a new link; the old one stops working",
      label: "Anyone with the link",
      menuLabel: "Share to anyone with a link",
      short: "Link",
    },
    onlyMe: {
      description: "Only you can hear this note",
      label: "Only me",
      menuLabel: "Only me",
      short: "Only me",
    },
  },
  auth: {
    checkingInvitation: "Checking your invitation…",
    createAccount: "Create account",
    creatingAccount: "Creating your account",
    email: "Email",
    firstAccount:
      "Create the first admin account for your voice archive. You can invite others from Settings once you’re signed in.",
    invited:
      "Create your account to listen to shared voice notes and record your own stories.",
    invitedBy: (name: string) => `${name} invites you to join Fonoteka`,
    name: "Name",
    newPassword: "New password",
    noAccount:
      "No account? Ask whoever runs this Fonoteka for an invitation link.",
    password: "Password",
    passwordHint: (min: number) => `At least ${min} characters.`,
    privateNotes: "Notes stay private until you share them.",
    resetLede: "Choose a new password. You’ll be signed out everywhere else.",
    saving: "Saving",
    setPassword: "Set password",
    signIn: "Sign in",
    signInLede: "Sign in to your notes.",
    signingIn: "Signing in",
    welcome: "Welcome to Fonoteka",
  },
  common: {
    backToNotes: "Back to notes",
    cancel: "Cancel",
    close: "Close",
    discard: "Discard",
    dismiss: "Dismiss",
    save: "Save",
    saving: "Saving",
    tryAgain: "Try again",
  },
  dictionary: {
    add: "Add",
    adminOnly:
      "Only admins can see the dictionary. If you are one, reload the page.",
    alreadyThere: (term: string) => `“${term}” is already in the dictionary.`,
    correct: "Fix dictionary words with AI after each transcription",
    correctFailed: (reason: string) => `The setting didn't change: ${reason}`,
    correctHint: (model: string) =>
      `${model} rewrites misheard dictionary words in the form the sentence needs, so base forms are enough. Nothing else in the transcript changes.`,
    correctUnavailable:
      "Not set up on this server. Set FONOTEKA_CORRECTOR_API_KEY to use it.",
    empty: "No terms yet.",
    full: (max: number) =>
      `The dictionary holds up to ${max} terms. Remove one first.`,
    hint: "Names and words transcripts should spell exactly as written. Re-transcribe a note to apply them to it.",
    loading: "Loading…",
    newTerm: "New term",
    remove: (term: string) => `Remove “${term}”`,
    saveFailed: (reason: string) => `The dictionary wasn't saved: ${reason}`,
    terms: "Dictionary terms",
    title: "Dictionary",
    tooLong: (term: string, max: number) =>
      `Shorten “${term}…” to ${max} characters or fewer.`,
  },
  errors: {
    adminOnly: "Only an admin can do that.",
    archiveUnavailable:
      "Fonoteka's recordings aren't answering. Try again in a moment.",
    audioTooLarge: "This recording is larger than Fonoteka accepts (32 MiB).",
    badRequest:
      "Fonoteka couldn't accept that. Check the tag names and descriptions.",
    cannotRemoveYourself:
      "You can't remove your own account. Ask another admin.",
    emailTaken: "That email already has an account. Sign in instead.",
    emptyAudio: "No sound was recorded. Try again.",
    httpStatus: (status: number) =>
      `Fonoteka couldn't answer just now (HTTP ${status}). Try again in a moment.`,
    invitationEmailMismatch:
      "This invitation is for a different email address.",
    invitationNotFound:
      "This invitation is no longer valid. Ask the person who invited you for a new link.",
    noteNotFound: "This note is no longer in the vault.",
    outOfReach:
      "Fonoteka is out of reach. Check your connection and try again.",
    passwordResetNotFound:
      "This reset link is unknown, already used, or expired. Ask an admin for a new one.",
    serverUnavailable:
      "Fonoteka's server didn't answer. Check the connection and try again.",
    sessionEnded: "Your session has ended. Sign in again.",
    shareLinkNotFound:
      "This link no longer works. Ask the person who sent it for a new one.",
    signInRefused: "That email and password don't match.",
    tagSuggestionFailed:
      "The model that suggests tags didn't give a usable answer. Try again in a moment.",
    tagSuggestionNotFound:
      "This suggestion is gone. Reload the page to see the current ones.",
    taxonomyFull: "There is no room for another tag. Remove one first.",
    tooManyAttempts: "Too many attempts. Wait a few seconds and try again.",
    vaultUnavailable:
      "Fonoteka's notes aren't answering. Try again in a moment.",
    wrongAddress:
      "Fonoteka refused this address. Open Fonoteka at the address your admin shared.",
  },
  feed: {
    fromBefore: "From before",
    monthAgo: "A month ago",
    newFromFamily: "New from the family",
    pause: (title: string) => `Pause ${title}`,
    play: (title: string) => `Play ${title}`,
    sixMonthsAgo: "Six months ago",
    threeMonthsAgo: "Three months ago",
    weekAgo: "A week ago",
    yearsAgo: (count: number) =>
      count === 1
        ? "A year ago today"
        : `${YEAR_WORDS[count - 2] ?? String(count)} years ago today`,
  },
  importing: {
    alreadyImported: "Already imported",
    choose: "Choose recordings",
    converting: "Converting",
    dates:
      "Fonoteka uses the recording time stored inside the file. Where a file has none, it uses the file's own date and says so.",
    fileDate: "file date",
    imported: "Imported",
    intro:
      "Bring in recordings you already have, such as files shared from Voice Memos. Each one becomes a private note on the day it was recorded.",
    leave: "Leave",
    leaveText:
      "The recordings still waiting won't be imported. You can import them later; the ones already in Fonoteka won't be added twice.",
    leaveTitle: "Stop importing?",
    needsHttps:
      "Importing needs Fonoteka's HTTPS address. Open it from there to import.",
    noSound: "This recording has no sound.",
    notAudio: "Fonoteka can't read this file as audio.",
    progress: (current: number, total: number) =>
      `Importing ${current} of ${total}. Keep this page open.`,
    skipped: "Skipped",
    start: "Start import",
    stay: "Keep importing",
    summary: (imported: number, already: number, skipped: number) =>
      `Done. Imported: ${imported}, already imported: ${already}, skipped: ${skipped}.`,
    tooLong: (minutes: number) =>
      `Longer than ${minutes} minutes, the most Fonoteka keeps in one note.`,
    unreadable: "Fonoteka couldn't read this file. Choose it again.",
    uploading: "Uploading",
    waiting: "Waiting",
  },
  note: {
    add: "Add",
    addToDictionary: "Add to dictionary",
    backToNotes: "Back to notes",
    close: "Close note",
    compare: "Compare",
    copyFailed: "The link wasn't copied. Select it and copy it yourself.",
    copyLink: "Copy link",
    delete: "Delete",
    deleteFailed: (reason: string) => `The note wasn't deleted: ${reason}`,
    deleteNote: "Delete note",
    deleteText:
      "The recording and its transcript are removed for everyone. This can't be undone.",
    deleteTitle: "Delete this note?",
    deleting: "Deleting",
    didntLoad: "The note didn't load. Check the connection and try again.",
    dontAdd: (term: string) => `Don't add ${term}`,
    editFailed: (reason: string) => `The transcript wasn't saved: ${reason}`,
    editTranscript: "Edit transcript",
    family: "Family",
    gone: "This note isn't here. It may have been deleted.",
    keepMine: "Keep mine",
    link: "Link",
    linkCopied: "Copied",
    linkDone: "Done",
    linkFailed: (reason: string) => `The link wasn't made: ${reason}`,
    linkField: "Link to this note",
    linkReady:
      "Anyone with this link can hear this note and read its transcript. Send it to them yourself; Fonoteka won't show it again.",
    newTranscript: "A new transcript is ready.",
    noWords: "No words in this recording.",
    offerFailed: (reason: string) => `The dictionary didn't change: ${reason}`,
    privateNote: "Private note",
    retranscribe: "Re-transcribe",
    retranscribeFailed: (reason: string) =>
      `The note wasn't transcribed again: ${reason}`,
    retranscribing: "Transcribing again…",
    share: "Share",
    shareSharedByLink: "Share, shared by link",
    shareSharedToCollection: "Share, shared to collection",
    sharedByLink: "Shared by link",
    sharedToCollection: "Shared to collection",
    tags: "Tags",
    title: "Note",
    transcript: "Transcript",
    untitled: "Recording",
    useNew: "Use it",
    visibilityFailed: (reason: string) =>
      `Who can hear this note didn't change: ${reason}`,
  },
  player: {
    didntLoad: "Didn't load",
    pause: "Pause",
    play: "Play",
    position: "Position",
    speed: "Speed",
  },
  progress: {
    captured: "Waiting to transcribe",
    classifying: "Adding details",
    failed: "Couldn’t process",
    linking: "Finishing up",
    retrying: "Trying again",
    transcribing: "Transcribing",
  },
  record: {
    audience: "Who can listen?",
    captureFailed: (reason: string) =>
      `${reason} Your recording is still here; keep it again to retry.`,
    couldntPrepare: "Fonoteka couldn't prepare this recording.",
    downloadOriginal: "Download the original audio",
    keep: "Keep",
    keepThisNote: "Keep this note?",
    listenBack: "Listen back",
    micDenied:
      "Fonoteka needs the microphone. Allow it in your browser's site settings, then try again.",
    micUnavailable:
      "The microphone didn't start. Check it's connected and not in use, then try again.",
    needsHttps:
      "Recording needs Fonoteka's HTTPS address. Open it from there to record.",
    newNote: "New note",
    noAudio: "No audio was recorded. Try recording again.",
    noRecorder:
      "This browser can't record audio. An up-to-date Safari, Firefox, or Chrome can.",
    noSound: "No sound reached the microphone. Try again.",
    overUploadLimit: "This recording exceeds Fonoteka's 32 MiB upload limit.",
    preparing: "Preparing",
    startRecording: "Record",
    stopRecording: "Stop recording",
    tooLong: "This recording is longer than Fonoteka can keep in one note.",
    waitingForMicrophone: "Waiting for the microphone",
  },
  roles: {
    admin: "admin",
    member: "member",
  },
  settings: {
    account: "Account",
    addDevice: "Add device",
    added: (day: string) => `Added ${day}`,
    admin: "Admin",
    createInvitation: "Create invitation",
    deviceNamePlaceholder: "Kitchen dictaphone",
    deviceToken:
      "Token for this device. Copy it now; Fonoteka can’t show it again.",
    devices: "Devices",
    devicesAdminNote: " You see everyone’s devices.",
    devicesNote: "A device token lets a recorder upload notes as you.",
    email: "Email",
    inviteEmailHint: "Optional. Only this address can accept.",
    inviteLink: "Send this link. It works once, for seven days.",
    language: "Language",
    languageAutomatic: "Same as this browser",
    languageNote: "Applies to this browser only.",
    member: "Member",
    newDeviceName: "New device name",
    people: "People",
    peopleNote:
      "Everyone sees shared notes; a private note is only for whoever recorded it. Admins invite and remove people and reset passwords.",
    remove: "Remove",
    removeConsequences:
      "They are signed out everywhere and their devices stop working. Their notes stay, visible to admins.",
    removeTitle: (name: string) => `Remove ${name}?`,
    removing: "Removing",
    resetLink:
      "Send this password reset link. It works once, for 24 hours, and signs that person out everywhere.",
    resetPassword: "Reset password",
    revoke: "Revoke",
    role: "Role",
    signOut: "Sign out",
    title: "Settings",
  },
  shared: {
    from: (name: string) => `${name} shared this recording with you.`,
    fromSomeone: "This recording was shared with you.",
    kept: "Kept on a family's own Fonoteka server.",
    title: "Shared recording",
  },
  suggestions: {
    accept: (name: string) => `Add ${name}`,
    accepted: (name: string, filed: number) =>
      `Added ${name} to ${plural(filed, { one: "{n} note", other: "{n} notes" })}.`,
    add: "Add",
    dismiss: (name: string) => `Dismiss ${name}`,
    failed: (reason: string) => `That didn't work: ${reason}`,
    hint: "Suggestions come from your notes, private ones included. Only you see them.",
    none: (day: string) => `No new tags to suggest. Last checked: ${day}.`,
    notYet: "Your notes haven't been checked yet.",
    scan: "Suggest now",
    scanFailed: (reason: string) =>
      `The last check for tags didn't finish: ${reason}`,
    scanning: "Reading your notes…",
    suggested: (count: number) =>
      plural(count, {
        one: "Suggested · {n} note",
        other: "Suggested · {n} notes",
      }),
    tooFew: (minimum: number) =>
      `Suggestions start once you have ${minimum} transcribed notes.`,
    unavailable:
      "Not set up on this server. Set FONOTEKA_TAG_SUGGESTER_API_KEY to use it.",
  },
  tags: {
    addTag: "Add tag",
    backToNotes: "Back to notes",
    describe: (name: string) => `What belongs in ${name}`,
    describePlaceholder: "What belongs in this tag",
    descriptionMissing: "Say what belongs in this tag.",
    descriptionTooLong: (max: number) => `Keep it to ${max} characters.`,
    empty:
      "No tags yet. Without tags, notes keep their transcript and are not filed.",
    lede: "Notes are filed under these tags once they are transcribed. Say what belongs in each so the right notes land in it.",
    loading: "Loading tags…",
    nameDuplicate: "Another tag already has this name.",
    nameFixed: "A tag's name can't change. Remove it and add a new one.",
    nameMissing: "Name this tag.",
    nameNoLetters: "Use letters or numbers in the name.",
    nameOf: (position: number) => `Name of tag ${position}`,
    namePlaceholder: "Name",
    nameTooLong: (max: number) => `Keep names to ${max} characters.`,
    navigation: "Tags navigation",
    remove: (name: string) => `Remove ${name}`,
    saveFailed: (reason: string) => `The tags weren't saved: ${reason}`,
    saved: "Tags saved",
    tag: "tag",
    tagAt: (position: number) => `tag ${position}`,
    title: "Tags",
    unsaved: "Unsaved changes",
  },
  time: {
    today: "Today",
    yesterday: "Yesterday",
  },
  timeline: {
    allTags: "All tags",
    anyone: "Anyone",
    chooseNote: "Choose a note to listen.",
    clearFilters: "Clear filters",
    jumpToMonth: "Jump to month",
    loadingOlder: "Loading older notes…",
    new: "New",
    noMatch: "No notes match.",
    noMatchFilters: "No notes match these filters. ",
    noMatchQuery: (query: string) =>
      `Nothing matches “${query}”. Try fewer words or another spelling.`,
    noNotesYet: "No notes yet. Press Record to make the first one.",
    note: "Note",
    noteCouldntShow: "This note couldn't be shown.",
    notes: "Notes",
    notesFailed:
      "The notes didn't load. Check the connection; Fonoteka tries again on its own.",
    olderFailed: "Older notes didn't load. ",
    recordedBy: "Recorded by",
    search: "Search",
    searchCount: (count: number) =>
      plural(count, { one: "{n} note", other: "{n} notes" }),
    searching: "Searching…",
    show: "Show",
    showAll: "All",
    showPrivate: "Private",
    showShared: "Shared",
    someone: "Someone",
    tags: "Tags",
    tagsCount: (count: number) =>
      plural(count, { one: "{n} tag", other: "{n} tags" }),
    tagsSelected: (count: number) => `Tags, ${count} selected`,
    unknownRecorder: "Unknown recorder",
  },
};

export type Messages = typeof en;
