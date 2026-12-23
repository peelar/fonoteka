import type { Messages } from "./en.js";
import { pluralOf } from "./plural.js";

const plural = pluralOf("pl-PL");

const characters = (count: number) =>
  plural(count, {
    few: "{n} znaki",
    many: "{n} znaków",
    one: "{n} znak",
    other: "{n} znaku",
  });

const years = (count: number) =>
  plural(count, { few: "lata", many: "lat", one: "rok", other: "roku" });

const YEAR_WORDS = [
  "dwa",
  "trzy",
  "cztery",
  "pięć",
  "sześć",
  "siedem",
  "osiem",
  "dziewięć",
  "dziesięć",
];

export const pl: Messages = {
  app: {
    account: (name: string) => `Konto: ${name}`,
    accountSettings: "Konto",
    dictionary: "Słownik",
    goToNotes: "Przejdź do swoich notatek",
    importRecordings: "Importuj nagrania",
    notFound: "Ta strona nie istnieje.",
    record: "Nagraj",
    recordNote: "Nagraj notatkę",
    search: "Szukaj",
    searchNotes: "Szukaj w notatkach",
    serverDown:
      "Serwer Fonoteki nie odpowiedział. Sprawdź połączenie i odśwież stronę.",
    settings: "Ustawienia",
    signOut: "Wyloguj się",
    somethingWentWrong: "Coś poszło nie tak przy wyświetlaniu tej strony.",
    tags: "Tagi",
  },
  audience: {
    collection: {
      description: "Każdy w tej przestrzeni może odsłuchać notatkę",
      label: "Wspólna kolekcja",
      menuLabel: "Udostępnij we wspólnej kolekcji",
      short: "Wspólna",
    },
    link: {
      description: "Każdy, komu wyślesz link, może posłuchać bez konta",
      descriptionOn:
        "Włączone. Wybierz ponownie, aby utworzyć nowy link; stary przestanie działać",
      label: "Każdy, kto ma link",
      menuLabel: "Udostępnij każdemu, kto ma link",
      short: "Link",
    },
    onlyMe: {
      description: "Tylko ty możesz odsłuchać tę notatkę",
      label: "Tylko ja",
      menuLabel: "Tylko ja",
      short: "Tylko ja",
    },
  },
  auth: {
    checkingInvitation: "Sprawdzamy zaproszenie…",
    createAccount: "Utwórz konto",
    creatingAccount: "Tworzenie konta",
    email: "E-mail",
    firstAccount:
      "Utwórz pierwsze konto administratora w swoim archiwum nagrań. Po zalogowaniu możesz zaprosić inne osoby w Ustawieniach.",
    invited:
      "Załóż konto, żeby posłuchać nagrań ze wspólnej kolekcji i nagrać własne opowieści.",
    invitedBy: (name: string) => `${name} zaprasza Cię do Fonoteki`,
    name: "Imię",
    newPassword: "Nowe hasło",
    noAccount:
      "Nie masz konta? Poproś osobę, która prowadzi tę Fonotekę, o link z zaproszeniem.",
    password: "Hasło",
    passwordHint: (min: number) => `Co najmniej ${characters(min)}.`,
    privateNotes: "Nagrania są prywatne, dopóki ich nie udostępnisz.",
    resetLede: "Wybierz nowe hasło. Pozostałe urządzenia zostaną wylogowane.",
    saving: "Zapisywanie",
    setPassword: "Ustaw hasło",
    signIn: "Zaloguj się",
    signInLede: "Zaloguj się do swoich notatek.",
    signingIn: "Logowanie",
    welcome: "Witaj w Fonotece",
  },
  common: {
    backToNotes: "Wróć do notatek",
    cancel: "Anuluj",
    close: "Zamknij",
    discard: "Odrzuć",
    dismiss: "Zamknij",
    save: "Zapisz",
    saving: "Zapisywanie",
    tryAgain: "Spróbuj ponownie",
  },
  dictionary: {
    add: "Dodaj",
    adminOnly:
      "Tylko administratorzy widzą słownik. Jeśli nim jesteś, odśwież stronę.",
    alreadyThere: (term: string) => `„${term}” już jest w słowniku.`,
    correct: "Poprawiaj słowa ze słownika przez AI po każdej transkrypcji",
    correctFailed: (reason: string) => `Nie zmieniono ustawienia: ${reason}`,
    correctHint: (model: string) =>
      `${model} poprawia źle usłyszane słowa ze słownika w formie, jakiej wymaga zdanie, więc wystarczą formy podstawowe. Nic innego w transkrypcji się nie zmienia.`,
    correctUnavailable:
      "Nie skonfigurowano na tym serwerze. Ustaw FONOTEKA_CORRECTOR_API_KEY, aby z tego korzystać.",
    empty: "Brak haseł.",
    full: (max: number) =>
      `Słownik mieści najwyżej ${plural(max, {
        few: "{n} hasła",
        many: "{n} haseł",
        one: "{n} hasło",
        other: "{n} hasła",
      })}. Najpierw usuń jedno.`,
    hint: "Imiona i słowa, które transkrypcja ma zapisywać dokładnie tak jak tutaj. Transkrybuj notatkę ponownie, aby je do niej zastosować.",
    loading: "Wczytywanie…",
    newTerm: "Nowe hasło",
    remove: (term: string) => `Usuń „${term}”`,
    saveFailed: (reason: string) => `Nie zapisano słownika: ${reason}`,
    terms: "Hasła słownika",
    title: "Słownik",
    tooLong: (term: string, max: number) =>
      `Skróć „${term}…” do ${characters(max)} lub mniej.`,
  },
  errors: {
    adminOnly: "Tylko administrator może to zrobić.",
    archiveUnavailable:
      "Nagrania Fonoteki nie odpowiadają. Spróbuj ponownie za chwilę.",
    audioTooLarge: "To nagranie jest większe, niż Fonoteka przyjmuje (32 MiB).",
    badRequest: "Fonoteka nie mogła tego przyjąć. Sprawdź nazwy i opisy tagów.",
    cannotRemoveYourself:
      "Nie możesz usunąć własnego konta. Poproś innego administratora.",
    emailTaken: "Ten adres e-mail ma już konto. Zaloguj się.",
    emptyAudio: "Nic nie zostało nagrane. Spróbuj ponownie.",
    httpStatus: (status: number) =>
      `Fonoteka nie mogła teraz odpowiedzieć (HTTP ${status}). Spróbuj ponownie za chwilę.`,
    invitationEmailMismatch: "To zaproszenie jest dla innego adresu e-mail.",
    invitationNotFound:
      "To zaproszenie jest już nieważne. Poproś osobę, która Cię zaprosiła, o nowy link.",
    noteNotFound: "Tej notatki już nie ma.",
    outOfReach:
      "Fonoteka jest poza zasięgiem. Sprawdź połączenie i spróbuj ponownie.",
    passwordResetNotFound:
      "Ten link do zmiany hasła jest nieznany, już użyty lub wygasł. Poproś administratora o nowy.",
    serverUnavailable:
      "Serwer Fonoteki nie odpowiedział. Sprawdź połączenie i spróbuj ponownie.",
    sessionEnded: "Twoja sesja wygasła. Zaloguj się ponownie.",
    shareLinkNotFound:
      "Ten link już nie działa. Poproś osobę, która go wysłała, o nowy.",
    signInRefused: "Nieprawidłowy e-mail lub hasło.",
    tagSuggestionFailed:
      "Model proponujący tagi nie dał użytecznej odpowiedzi. Spróbuj ponownie za chwilę.",
    tagSuggestionNotFound:
      "Tej propozycji już nie ma. Odśwież stronę, aby zobaczyć aktualne.",
    taxonomyFull: "Nie ma miejsca na kolejny tag. Najpierw usuń któryś.",
    tooManyAttempts:
      "Zbyt wiele prób. Odczekaj kilka sekund i spróbuj ponownie.",
    vaultUnavailable:
      "Notatki Fonoteki nie odpowiadają. Spróbuj ponownie za chwilę.",
    wrongAddress:
      "Fonoteka odrzuciła ten adres. Otwórz Fonotekę pod adresem udostępnionym przez administratora.",
  },
  feed: {
    fromBefore: "Wspomnienie",
    monthAgo: "Miesiąc temu",
    newFromFamily: "Nowe od rodziny",
    pause: (title: string) => `Wstrzymaj: ${title}`,
    play: (title: string) => `Odtwórz: ${title}`,
    sixMonthsAgo: "Pół roku temu",
    threeMonthsAgo: "Trzy miesiące temu",
    weekAgo: "Tydzień temu",
    yearsAgo: (count: number) =>
      count === 1
        ? "Dokładnie rok temu"
        : `Dokładnie ${YEAR_WORDS[count - 2] ?? String(count)} ${years(count)} temu`,
  },
  importing: {
    alreadyImported: "Już zaimportowane",
    choose: "Wybierz nagrania",
    converting: "Konwertowanie",
    dates:
      "Fonoteka bierze czas nagrania zapisany w pliku. Gdy plik go nie ma, bierze datę samego pliku i to zaznacza.",
    fileDate: "data pliku",
    imported: "Zaimportowane",
    intro:
      "Dodaj nagrania, które już masz, na przykład pliki udostępnione z Notatek głosowych. Każde stanie się prywatną notatką w dniu, w którym je nagrano.",
    leave: "Wyjdź",
    leaveText:
      "Nagrania, które jeszcze czekają, nie zostaną zaimportowane. Możesz zaimportować je później; te, które już są w Fonotece, nie dodadzą się drugi raz.",
    leaveTitle: "Przerwać import?",
    needsHttps:
      "Import działa tylko pod adresem HTTPS Fonoteki. Otwórz go tam, aby importować.",
    noSound: "To nagranie nie zawiera dźwięku.",
    notAudio: "Fonoteka nie potrafi odczytać tego pliku jako dźwięku.",
    progress: (current: number, total: number) =>
      `Importuję ${current} z ${total}. Nie zamykaj tej strony.`,
    skipped: "Pominięte",
    start: "Zacznij import",
    stay: "Importuj dalej",
    summary: (imported: number, already: number, skipped: number) =>
      `Gotowe. Zaimportowane: ${imported}, już zaimportowane: ${already}, pominięte: ${skipped}.`,
    tooLong: (minutes: number) =>
      `Dłuższe niż ${minutes} min, a tyle najwyżej Fonoteka mieści w jednej notatce.`,
    unreadable: "Fonoteka nie mogła odczytać tego pliku. Wybierz go ponownie.",
    uploading: "Przesyłanie",
    waiting: "Czeka",
  },
  note: {
    add: "Dodaj",
    addToDictionary: "Dodaj do słownika",
    backToNotes: "Wróć do notatek",
    close: "Zamknij notatkę",
    compare: "Porównaj",
    copyFailed: "Nie skopiowano linku. Zaznacz go i skopiuj samodzielnie.",
    copyLink: "Kopiuj link",
    delete: "Usuń",
    deleteFailed: (reason: string) => `Nie usunięto notatki: ${reason}`,
    deleteNote: "Usuń notatkę",
    deleteText:
      "Nagranie i jego transkrypcja zostaną usunięte dla wszystkich. Tego nie można cofnąć.",
    deleteTitle: "Usunąć tę notatkę?",
    deleting: "Usuwanie",
    didntLoad:
      "Notatka się nie wczytała. Sprawdź połączenie i spróbuj ponownie.",
    dontAdd: (term: string) => `Nie dodawaj „${term}”`,
    editFailed: (reason: string) => `Nie zapisano transkrypcji: ${reason}`,
    editTranscript: "Edytuj transkrypcję",
    family: "Rodzina",
    gone: "Tej notatki tu nie ma. Mogła zostać usunięta.",
    keepMine: "Zostaw moją",
    link: "Link",
    linkCopied: "Skopiowano",
    linkDone: "Gotowe",
    linkFailed: (reason: string) => `Nie utworzono linku: ${reason}`,
    linkField: "Link do tej notatki",
    linkReady:
      "Każdy, kto ma ten link, może odsłuchać tę notatkę i przeczytać jej transkrypcję. Wyślij go samodzielnie; Fonoteka nie pokaże go ponownie.",
    newTranscript: "Jest nowa transkrypcja.",
    noWords: "W tym nagraniu nie ma słów.",
    offerFailed: (reason: string) => `Słownik się nie zmienił: ${reason}`,
    privateNote: "Prywatna notatka",
    retranscribe: "Transkrybuj ponownie",
    retranscribeFailed: (reason: string) =>
      `Nie udało się ponownie transkrybować notatki: ${reason}`,
    retranscribing: "Ponowna transkrypcja…",
    share: "Udostępnij",
    shareSharedByLink: "Udostępnij, udostępniona przez link",
    shareSharedToCollection: "Udostępnij, we wspólnej kolekcji",
    sharedByLink: "Udostępniona przez link",
    sharedToCollection: "We wspólnej kolekcji",
    tags: "Tagi",
    title: "Notatka",
    transcript: "Transkrypcja",
    untitled: "Nagranie",
    useNew: "Użyj jej",
    visibilityFailed: (reason: string) =>
      `Nie zmieniono, kto może odsłuchać tę notatkę: ${reason}`,
  },
  player: {
    didntLoad: "Nie wczytano",
    pause: "Pauza",
    play: "Odtwórz",
    position: "Pozycja",
    speed: "Prędkość",
  },
  progress: {
    captured: "Czeka na transkrypcję",
    classifying: "Dodawanie szczegółów",
    failed: "Nie udało się przetworzyć",
    linking: "Kończenie",
    retrying: "Ponowna próba",
    transcribing: "Transkrypcja",
  },
  record: {
    audience: "Kto może odsłuchać?",
    captureFailed: (reason: string) =>
      `${reason} Nagranie wciąż tu jest; zachowaj je ponownie, aby spróbować jeszcze raz.`,
    couldntPrepare: "Fonoteka nie mogła przygotować tego nagrania.",
    downloadOriginal: "Pobierz oryginalne nagranie",
    keep: "Zachowaj",
    keepThisNote: "Zachować tę notatkę?",
    listenBack: "Odsłuchaj",
    micDenied:
      "Fonoteka potrzebuje mikrofonu. Zezwól na niego w ustawieniach witryny w przeglądarce i spróbuj ponownie.",
    micUnavailable:
      "Mikrofon się nie uruchomił. Sprawdź, czy jest podłączony i nieużywany, i spróbuj ponownie.",
    needsHttps:
      "Nagrywanie działa tylko pod adresem HTTPS Fonoteki. Otwórz go tam, aby nagrywać.",
    newNote: "Nowa notatka",
    noAudio: "Nic nie nagrano. Spróbuj nagrać ponownie.",
    noRecorder:
      "Ta przeglądarka nie potrafi nagrywać dźwięku. Aktualne Safari, Firefox lub Chrome to potrafią.",
    noSound: "Do mikrofonu nie dotarł żaden dźwięk. Spróbuj ponownie.",
    overUploadLimit:
      "To nagranie przekracza limit przesyłania Fonoteki (32 MiB).",
    preparing: "Przygotowywanie",
    startRecording: "Nagraj",
    stopRecording: "Zatrzymaj nagrywanie",
    tooLong:
      "To nagranie jest za długie, by Fonoteka zmieściła je w jednej notatce.",
    waitingForMicrophone: "Czekam na mikrofon",
  },
  roles: {
    admin: "administrator",
    member: "członek",
  },
  settings: {
    account: "Konto",
    addDevice: "Dodaj urządzenie",
    added: (day: string) => `Dodano: ${day}`,
    admin: "Administrator",
    createInvitation: "Utwórz zaproszenie",
    deviceNamePlaceholder: "Dyktafon w kuchni",
    deviceToken:
      "Token tego urządzenia. Skopiuj go teraz; Fonoteka nie pokaże go ponownie.",
    devices: "Urządzenia",
    devicesAdminNote: " Widzisz urządzenia wszystkich osób.",
    devicesNote:
      "Token urządzenia pozwala rejestratorowi przesyłać notatki w twoim imieniu.",
    email: "E-mail",
    inviteEmailHint:
      "Opcjonalnie. Tylko ten adres będzie mógł przyjąć zaproszenie.",
    inviteLink: "Wyślij ten link. Działa jeden raz, przez siedem dni.",
    language: "Język",
    languageAutomatic: "Jak w tej przeglądarce",
    languageNote: "Dotyczy tylko tej przeglądarki.",
    member: "Członek",
    newDeviceName: "Nazwa nowego urządzenia",
    people: "Osoby",
    peopleNote:
      "Wszyscy widzą udostępnione notatki; prywatna notatka jest tylko dla osoby, która ją nagrała. Administratorzy zapraszają i usuwają osoby oraz resetują hasła.",
    remove: "Usuń",
    removeConsequences:
      "Ta osoba zostanie wszędzie wylogowana, a jej urządzenia przestaną działać. Jej notatki zostaną, widoczne dla administratorów.",
    removeTitle: (name: string) => `Usunąć osobę ${name}?`,
    removing: "Usuwanie",
    resetLink:
      "Wyślij ten link do zmiany hasła. Działa jeden raz, przez 24 godziny, i wylogowuje tę osobę wszędzie.",
    resetPassword: "Zresetuj hasło",
    revoke: "Unieważnij",
    role: "Rola",
    signOut: "Wyloguj się",
    title: "Ustawienia",
  },
  shared: {
    from: (name: string) => `${name} udostępnia Ci to nagranie.`,
    fromSomeone: "To nagranie zostało Ci udostępnione.",
    kept: "Przechowywane w Fonotece na własnym serwerze pewnej rodziny.",
    title: "Udostępnione nagranie",
  },
  suggestions: {
    accept: (name: string) => `Dodaj ${name}`,
    accepted: (name: string, filed: number) =>
      `Dodano tag ${name} do ${plural(filed, {
        few: "{n} notatek",
        many: "{n} notatek",
        one: "{n} notatki",
        other: "{n} notatki",
      })}.`,
    add: "Dodaj",
    dismiss: (name: string) => `Odrzuć ${name}`,
    failed: (reason: string) => `Nie udało się: ${reason}`,
    hint: "Propozycje pochodzą z Twoich notatek, także prywatnych. Widzisz je tylko Ty.",
    none: (day: string) =>
      `Brak nowych propozycji. Ostatnie sprawdzenie: ${day}.`,
    notYet: "Twoje notatki nie zostały jeszcze sprawdzone.",
    scan: "Zaproponuj teraz",
    scanFailed: (reason: string) =>
      `Ostatnie szukanie tagów nie powiodło się: ${reason}`,
    scanning: "Czytanie notatek…",
    suggested: (count: number) =>
      plural(count, {
        few: "Propozycja · {n} notatki",
        many: "Propozycja · {n} notatek",
        one: "Propozycja · {n} notatka",
        other: "Propozycja · {n} notatki",
      }),
    tooFew: (minimum: number) =>
      `Propozycje pojawią się, gdy liczba przepisanych notatek osiągnie ${minimum}.`,
    unavailable:
      "Nie skonfigurowano na tym serwerze. Ustaw FONOTEKA_TAG_SUGGESTER_API_KEY, aby z tego korzystać.",
  },
  tags: {
    addTag: "Dodaj tag",
    backToNotes: "Wróć do notatek",
    describe: (name: string) => `Co należy do tagu ${name}`,
    describePlaceholder: "Co należy do tego tagu",
    descriptionMissing: "Napisz, co należy do tego tagu.",
    descriptionTooLong: (max: number) => `Maksymalnie ${characters(max)}.`,
    empty:
      "Nie ma jeszcze tagów. Bez tagów notatki zachowują transkrypcję, ale nie są porządkowane.",
    lede: "Notatki trafiają do tych tagów po transkrypcji. Opisz, co należy do każdego z nich, żeby właściwe notatki trafiały we właściwe miejsce.",
    loading: "Wczytywanie tagów…",
    nameDuplicate: "Inny tag ma już tę nazwę.",
    nameFixed: "Nazwy tagu nie można zmienić. Usuń go i dodaj nowy.",
    nameMissing: "Nazwij ten tag.",
    nameNoLetters: "Użyj w nazwie liter lub cyfr.",
    nameOf: (position: number) => `Nazwa tagu ${position}`,
    namePlaceholder: "Nazwa",
    nameTooLong: (max: number) =>
      `Nazwa może mieć najwyżej ${characters(max)}.`,
    navigation: "Nawigacja tagów",
    remove: (name: string) => `Usuń ${name}`,
    saveFailed: (reason: string) => `Nie zapisano tagów: ${reason}`,
    saved: "Zapisano tagi",
    tag: "tag",
    tagAt: (position: number) => `tag ${position}`,
    title: "Tagi",
    unsaved: "Niezapisane zmiany",
  },
  time: {
    today: "Dzisiaj",
    yesterday: "Wczoraj",
  },
  timeline: {
    allTags: "Wszystkie tagi",
    anyone: "Każdy",
    chooseNote: "Wybierz notatkę, aby jej posłuchać.",
    clearFilters: "Wyczyść filtry",
    jumpToMonth: "Przejdź do miesiąca",
    loadingOlder: "Wczytywanie starszych notatek…",
    new: "Nowa",
    noMatch: "Brak pasujących notatek.",
    noMatchFilters: "Żadna notatka nie pasuje do tych filtrów. ",
    noMatchQuery: (query: string) =>
      `Nic nie pasuje do „${query}”. Spróbuj mniej słów albo innej pisowni.`,
    noNotesYet:
      "Nie ma jeszcze notatek. Naciśnij Nagraj, aby utworzyć pierwszą.",
    note: "Notatka",
    noteCouldntShow: "Nie można wyświetlić tej notatki.",
    notes: "Notatki",
    notesFailed:
      "Notatki się nie wczytały. Sprawdź połączenie; Fonoteka sama spróbuje ponownie.",
    olderFailed: "Starsze notatki się nie wczytały. ",
    recordedBy: "Nagrane przez",
    search: "Szukaj",
    searchCount: (count: number) =>
      plural(count, {
        few: "{n} notatki",
        many: "{n} notatek",
        one: "{n} notatka",
        other: "{n} notatki",
      }),
    searching: "Szukam…",
    show: "Pokaż",
    showAll: "Wszystkie",
    showPrivate: "Prywatne",
    showShared: "Udostępnione",
    someone: "Ktoś",
    tags: "Tagi",
    tagsCount: (count: number) =>
      plural(count, {
        few: "{n} tagi",
        many: "{n} tagów",
        one: "{n} tag",
        other: "{n} tagu",
      }),
    tagsSelected: (count: number) => `Tagi, wybrane: ${count}`,
    unknownRecorder: "Nieznany autor",
  },
};
