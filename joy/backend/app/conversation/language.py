import re
import unicodedata

SUPPORTED_LANGUAGES = frozenset({"en", "pcm", "yo", "ig", "ha"})

_MARKERS: dict[str, tuple[str, ...]] = {
    "pcm": ("dey", "wetin", "abeg", "no be", "una", "wahala"),
    "yo": ("bawo", "epele", "ẹpele", "jowo", "jọ̀wọ́", "eese", "ẹsẹ"),
    "ig": ("kedu", "ndewo", "biko", "mgbu", "ikpere"),
    "ha": ("ina", "ciwo", "gwiwa", "don allah", "na gode"),
}

# Everyday words, without tone marks or dots. None decides alone: some are also names or words in
# another language, so a message needs several (see _by_vocabulary). Leave out words that make a
# plain English answer look local: "no chest pain" must stay English.
_WORDS: dict[str, frozenset[str]] = {
    "pcm": frozenset(
        "dey wetin abeg una wahala wey don fit wan sabi comot dis dat dem abi pikin belle waka oga sef nko "
        "na im e no tey".split()
    ),
    "yo": frozenset(
        "mo emi mi ni ti n ko ki fe se je wa si lati ati ninu fun lori eyin orunkun ese ori owo apa ejika orun aya "
        "irora dun dunmi ara oruko dokita osu ose ojo ojumo lana leni loni pupo gan bawo jowo ejo epele beeni rara "
        "kaaro kaasan kaale ekaro ekaasan eku ese iranlowo gbe rin joko sun nigbati leyin".split()
    ),
    "ig": frozenset(
        "m na egbu mu mgbu azu ukwu aka isi olu ikpere ubu ahu afo ubochi izu onwa afo aha bu gi ya ka nke ndi biko "
        "kedu ndewo nnoo achoro choro enwere nwere enwe enweghi mere kemgbe ugbu taa unyaahu dokita enyemaka ije oke "
        "ihe adighi mma daalu imela ee mba onye anyi".split()
    ),
    "ha": frozenset(
        "ina yana tana ciwo zafi baya bayana bayan kafa kafata gwiwa gwiwata hannu wuya kai kaina jiki jikina kugu "
        "sannu nagode na gode ne ce ni da ba tun kwana kwanaki mako makonni wata watanni sunana suna likita "
        "taimako taimake so iya tafiya zama barci yau jiya sosai yaya barka ji jin wajen nake yake akwai".split()
    ),
}
_ENGLISH = frozenset(
    "the a an and is are was were i my me you your it this that to of for in on at with have has had been can could "
    "will would do does did not when what where how who why please hello hi name pain hurts since after before back "
    "knee neck shoulder leg week weeks day days month months book need want thank thanks from about just very".split()
)
# A greeting on its own
_GREETINGS: dict[str, frozenset[str]] = {
    "pcm": frozenset({"how you dey", "how body", "how una dey", "wetin dey happen"}),
    "yo": frozenset({"e kaaro", "e kaaaro", "ekaaro", "ekaro", "e kaasan", "ekaasan", "e kaale", "ekaale", "e ku irole", "e nle", "beeni"}),
    "ig": frozenset({"nnoo", "ndewo", "ututu oma", "ehihie oma", "mgbede oma", "i boola chi", "daalu"}),
    "ha": frozenset({"sannu", "sannunku", "ina kwana", "ina wuni", "barka", "barka da safiya", "salamu alaikum", "nagode"}),
}
# Letters only one of the languages uses; tone marks are taken off first
_LETTERS = {"yo": "ẹṣ", "ig": "ịụṅ", "ha": "ɗɓƙƴ"}
_TONES = {"\u0300", "\u0301", "\u0304", "\u030c", "\u0302"}
_WORD_RE = re.compile(r"[^\W\d_]+")

# Whole message only: "how far" or "how far" + na/now and/or ?/! then end/emoji.
# A comma prefix to an English sentence ("How far, can I...") is not pidgin.
_HOW_FAR_GREETING = re.compile(
    r"^how far(?:\s+(?:na|now))?\s*[?!]*"
    r"(?:\s*[\U0001F300-\U0001FAFF\u2600-\u27BF\ufe0f]+)*"
    r"\s*$",
    re.IGNORECASE,
)


def _normalize(text: str) -> str:
    return unicodedata.normalize("NFKC", text)


def _toneless(text: str) -> str:
    """Lower case without tone marks; the dots under ẹ ọ ṣ ị ụ stay."""
    split = unicodedata.normalize("NFD", _normalize(text).casefold())
    return unicodedata.normalize("NFC", "".join(ch for ch in split if ch not in _TONES))


def _plain(text: str) -> str:
    split = unicodedata.normalize("NFD", text)
    return "".join(ch for ch in split if not unicodedata.combining(ch))


def _by_vocabulary(text: str) -> str | None:
    """The language most of the words belong to, or None when it isn't clear.

    A Nigerian name or one local word in an English sentence never counts: a language needs at
    least two different words of its own, a third of the message, more than English has, and more
    than any other language."""
    dotted = _WORD_RE.findall(_toneless(text))
    if not dotted:
        return None
    words = [_plain(word) for word in dotted]
    whole = " ".join(words)
    for code, greetings in _GREETINGS.items():
        if whole in greetings:
            return code
    english = sum(1 for word in words if word in _ENGLISH)
    scores: dict[str, int] = {}
    for code, vocabulary in _WORDS.items():
        letters = _LETTERS.get(code, "")
        scores[code] = len({
            plain for plain, word in zip(words, dotted)
            if plain in vocabulary or any(letter in word for letter in letters)
        })
    ranked = sorted(scores.items(), key=lambda item: item[1], reverse=True)
    (best, hits), (_, second) = ranked[0], ranked[1]
    if hits < 2 or hits <= second or hits <= english or hits * 3 < len(words):
        return None
    return best


def _is_wordish(ch: str) -> bool:
    category = unicodedata.category(ch)
    return category[0] in {"L", "M", "N"} or ch == "_"


def _has_marker(text: str, marker: str) -> bool:
    haystack = _normalize(text).casefold()
    needle = _normalize(marker).casefold()
    if not needle:
        return False
    start = 0
    while True:
        idx = haystack.find(needle, start)
        if idx < 0:
            return False
        end = idx + len(needle)
        left_ok = idx == 0 or not _is_wordish(haystack[idx - 1])
        right_ok = end >= len(haystack) or not _is_wordish(haystack[end])
        if left_ok and right_ok:
            return True
        start = idx + 1


def mirror_language(user_text: str, last_known: str | None) -> str:
    text = _normalize(user_text).strip()
    if _HOW_FAR_GREETING.search(text):
        return "pcm"
    for code, markers in _MARKERS.items():
        if any(_has_marker(text, marker) for marker in markers):
            return code
    code = _by_vocabulary(text)
    if code:
        return code
    if last_known in SUPPORTED_LANGUAGES:
        return last_known
    return "en"
