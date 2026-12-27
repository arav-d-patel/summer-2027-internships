// Reads each company's own public job board, keeps the 2027 internships in the
// US, and writes internships.json and the lists in README.md. No keys, nothing
// to install. Once a day, slowly: one request at a time to each service.
//   node update.mjs            read every board
//   node update.mjs --lists    only rebuild the README from internships.json
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const SITE = "https://hespercareers.com";
const YEAR = 2027;
const NOW = new Date();
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const INTERN = /\bintern(ship)?s?\b|\bco-?ops?\b|\bsummer (analyst|associate)\b/i;
const NOT_FOR_STUDENTS = /\b(internal|international)\b(?!.*\bintern(ship)?s?\b)|\b(intern(ship)?s?) (program )?(manager|coordinator|recruiter|supervisor|lead)\b|\bhigh school\b|\b(pharmacy|dietetic|chaplain|nurse|nursing|clinical social work|pastoral) (intern|resident)|\bresidency\b|\btest (job|posting)\b/i;

// ------------------------------------------------------------ reading boards
const PACE = { greenhouse: 700, lever: 500, ashby: 500, smartrecruiters: 700, workday: 2200 };
// A service that keeps saying "too many" is left alone until tomorrow.
const enough = new Set();
async function ask(url, init, tries = 0) {
  const host = new URL(url).hostname.split(".").slice(-2).join(".");
  if (enough.has(host)) return null;
  try {
    const r = await fetch(url, { ...init, headers: { accept: "application/json", ...(init?.headers ?? {}) }, signal: AbortSignal.timeout(20_000) });
    if (r.status === 429) {
      if (tries >= 2) {
        enough.add(host);
        return null;
      }
      await wait(Math.min(Number(r.headers.get("retry-after")) || 20 * (tries + 1), 60) * 1000);
      return ask(url, init, tries + 1);
    }
    return r.ok ? await r.json() : null;
  } catch {
    return null;
  }
}
const daysAgo = (n) => new Date(NOW - n * 864e5).toISOString();
const read = {
  async greenhouse(b) {
    const d = await ask(`https://boards-api.greenhouse.io/v1/boards/${b.slug}/jobs`);
    return d && (d.jobs ?? []).map((j) => ({ title: j.title, where: j.location?.name, posted: j.first_published ?? j.updated_at, url: j.absolute_url }));
  },
  async lever(b) {
    const d = await ask(`https://api.lever.co/v0/postings/${b.slug}?mode=json`);
    return Array.isArray(d) ? d.map((j) => ({ title: j.text, where: (j.categories?.allLocations ?? [j.categories?.location]).filter(Boolean).join("; "), posted: new Date(j.createdAt).toISOString(), url: j.hostedUrl })) : null;
  },
  async ashby(b) {
    const d = await ask(`https://api.ashbyhq.com/posting-api/job-board/${b.slug}`);
    return d && (d.jobs ?? []).filter((j) => j.isListed !== false).map((j) => ({ title: j.title, where: [j.location, ...(j.secondaryLocations ?? []).map((l) => l.location)].filter(Boolean).join("; "), posted: j.publishedAt, url: j.jobUrl }));
  },
  async smartrecruiters(b) {
    const d = await ask(`https://api.smartrecruiters.com/v1/companies/${b.slug}/postings?q=intern&country=us&limit=100`);
    return d && (d.content ?? []).map((j) => ({ title: j.name, where: `${j.location?.city ?? ""}, ${(j.location?.region ?? "").toUpperCase()}, United States`, posted: j.releasedDate, url: `https://jobs.smartrecruiters.com/${b.slug}/${j.id}` }));
  },
  // Big employers' career sites. "Posted 3 Days Ago" is all they say about the date.
  async workday(b) {
    const base = `https://${b.slug}.${b.wd}.myworkdayjobs.com`;
    const rows = [];
    for (let offset = 0; offset < 100; offset += 20) {
      if (offset) await wait(PACE.workday);
      const d = await ask(`${base}/wday/cxs/${b.slug}/${b.site}/jobs`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ appliedFacets: {}, limit: 20, offset, searchText: `intern ${YEAR}` }) });
      if (!d) return offset ? rows : null;
      const page = d.jobPostings ?? [];
      for (const j of page) {
        const n = /(\d+)\+? days? ago/i.exec(j.postedOn ?? "")?.[1];
        const posted = /today/i.test(j.postedOn ?? "") ? daysAgo(0) : /yesterday/i.test(j.postedOn ?? "") ? daysAgo(1) : n ? daysAgo(Number(n)) : null;
        rows.push({ title: j.title, where: j.locationsText, posted, old: /30\+/.test(j.postedOn ?? ""), url: `${base}/${b.site}${j.externalPath}` });
      }
      if (page.length < 20 || !page.some((j) => INTERN.test(j.title))) break;
    }
    return rows;
  },
};

// ------------------------------------------------------------ what to keep
const STATES = "AL|AK|AZ|AR|CA|CO|CT|DE|DC|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY";
const STATE_NAMES = "Alabama|Alaska|Arizona|Arkansas|California|Colorado|Connecticut|Delaware|Florida|Georgia|Hawaii|Idaho|Illinois|Indiana|Iowa|Kansas|Kentucky|Louisiana|Maine|Maryland|Massachusetts|Michigan|Minnesota|Mississippi|Missouri|Montana|Nebraska|Nevada|New Hampshire|New Jersey|New Mexico|New York|North Carolina|North Dakota|Ohio|Oklahoma|Oregon|Pennsylvania|Rhode Island|South Carolina|South Dakota|Tennessee|Texas|Utah|Vermont|Virginia|Washington|West Virginia|Wisconsin|Wyoming";
const US = new RegExp(`\\b(United States|USA|U\\.S\\.|US)\\b|[,-] ?(${STATES})\\b|\\b(${STATE_NAMES})\\b|\\b(NYC|San Francisco|Los Angeles|Chicago|Boston|Seattle|Austin|Denver|Atlanta|Miami|Philadelphia|San Diego|San Jose|Palo Alto|Mountain View|Washington,? D\\.?C)\\b`);
const ELSEWHERE = /\b(Canada|Ontario|Toronto|Vancouver|London|United Kingdom|UK|India|Bengaluru|Bangalore|Hyderabad|Pune|Germany|France|Paris|Ireland|Dublin|Singapore|Israel|Mexico|Brazil|China|Shanghai|Japan|Tokyo|Poland|Spain|Netherlands|Amsterdam|Australia|Sydney)\b/;
export const inUS = (where = "") => where.split(/;|\|/).some((w) => US.test(w) && !ELSEWHERE.test(w));

export function keep(j) {
  const t = j.title ?? "";
  if (!INTERN.test(t) || NOT_FOR_STUDENTS.test(t) || !inUS(j.where)) return false;
  const years = [...t.matchAll(/\b(20\d\d)\b/g)].map((m) => Number(m[1]));
  if (years.length) return years.includes(YEAR);
  if (/\b(fall|autumn|winter)\b/i.test(t) && !/summer|spring/i.test(t)) return false;
  // No year in the title: only if it went up since September, when 2027 hiring starts.
  return !j.old && !!j.posted && j.posted >= `${YEAR - 1}-09-01`;
}

// First match wins, so what a title is mostly about comes before what it mentions.
const MEDIA = "Marketing, media and communications", FIN = "Finance and accounting", SALES = "Sales and partnerships", STRAT = "Consulting and strategy", POLICY = "Policy, legal and nonprofit", PEOPLE = "People and HR", DESIGN = "Design and creative", PRODUCT = "Product and project management", OPS = "Operations and supply chain", DATA = "Data and analytics", SCI = "Science and health", SOFT = "Software and IT", ENG = "Engineering and hardware", ELSE = "Everything else";
const FIELDS = [
  [POLICY, /\blegal\b|\blaw\b|litigation|policy|government (affairs|relations)|(public|external|corporate) affairs|advocacy|organiz(er|ing)\b|regulatory|compliance|\bESG\b|sustainability|social impact|philanthrop|civic|voting|democracy/i],
  [PEOPLE, /human resources|\bHR\b|people (team|partner|operations|analytics|&|and|programs)|talent (acq|dev|man|part|op)|recruit(ing|ment|er)|learning (and|&) development|total rewards|employee (experience|relations)/i],
  [DATA, /\bdata (scien|analy|engineer|visual)|\banalytics\b|statistic|business intelligence|decision science|insights analyst|\bactuar/i],
  [SOFT, /software|developer|full.?stack|front.?end|back.?end|\bIT\b|information technology|cyber|machine learning|\bML\b|deep learning|computer vision|\bLLMs?\b|\bVLMs?\b|foundation models?|\bAI (engineer|research|foundations|scien)|applied scientist|research (engineer|scientist)|cloud|devops|\bSRE\b|\bios\b|android|programmer|systems? admin|gameplay|security (engineer|analyst|operations)|(application|infrastructure|information|product|cloud|network) security|emerging technology|technology intern|perception|autonomy|simulation|algorithm|compiler|kernel/i],
  [SCI, /biolog|chemis|biophys|clinical|medical|pharma|laborator|\blab\b|patient|oncolog|epidemiolog|biostat|genom|toxicolog|nutrition|assay|\bR&D\b|drug|therapeutic|scien(ce|tist)|\bCMC\b|biologics|process development|neuro|immun|drug substance|formulation/i],
  [DESIGN, /(graphic|visual|motion|brand|product|web|interior|apparel|footwear|fashion|experience|exterior|game|level|industrial|communication|print|textile|set|sound|color|colour) design|design (and|&) production|designer|creative|\bUX\b|\bUI\b|(user|experience) research|animator|illustrat|video (edit|produc)|(?<!thin[- ])film|photograph|animation|\bart(ist)?\b|merchandis|buying|\bbuyer\b|curat|\bdesign intern/i],
  [ENG, /engineer|hardware|mechanical|electrical|robot|manufactur|aero|avionics|firmware|embedded|asic|silicon|chip|optical|thermal|propulsion|civil|materials|technician|\bCAD\b|validation|verification|\btest(ing)?\b|tech ops|powertrain|battery|vehicle|machinist|weld|power systems|plasma|^\W*production\W*$/i],
  [MEDIA, /marketing|brand|social media|content|communications?|public relations|\bPR\b|\bmedia\b|editor(ial)?\b|journalis|news|broadcast|producer|copywrit|advertis|growth|community|events?\b|publicity|audience|\bA&R\b|music|radio|\bTV\b|television|streaming|sports|athlete/i],
  [FIN, /financ|account(ing|ant)|audit|\btax\b|treasury|invest(ment|or|ing)|banking|capital markets|wealth|equity|equities|credit|underwrit|trad(ing|er)|quant|valuation|asset management|summer analyst|fp&a|economic|\brisk\b|fixed income|portfolio|fund|mergers/i],
  [SALES, /\bsales\b|business development|partnerships?|account (management|executive|manager)|customer success|\bBDR\b|\bSDR\b|go-to-market|\bGTM\b|client|revenue|enablement/i],
  [PRODUCT, /product (manage|owner|operations|analyst|strategy|marketing)|project manage|program manage|associate product|\bprogram\b.*\bmanag/i],
  [STRAT, /consult|strateg|corporate development|transformation|business analyst|chief of staff|business operations|bizops/i],
  [OPS, /operations?\b|supply chain|logistics|procurement|sourcing|warehouse|distribution|inventory|planning|\bstores?\b|retail|hospitality|facilities|real estate|construction|safety|\bEHS\b|quality|administrat/i],
];
// When the title doesn't say, who's hiring usually does.
const BY_COMPANY = [
  [POLICY, /^(ACLU|Common Cause|Brookings|Southern Poverty Law Center|Planned Parenthood|EMILYs List|Sierra Club|The Trevor Project|Code for America|Democracy Forward|ProPublica|charity: water|Ashoka|GiveDirectly|DonorsChoose|Team Rubicon|ActBlue|BerlinRosen|FGS Global)$/],
  [MEDIA, /^(NBCUniversal|Sony Music|A24|Axios|Forbes|BuzzFeed|Vox Media|Hypebeast|Crooked Media|Semafor|The Athletic|Skydance|Disney|Sphere Entertainment|AEG Worldwide|Philadelphia Eagles|Boston Red Sox|San Francisco Giants)$/],
  [SCI, /^(Amgen|Bristol Myers Squibb|Biogen|AbbVie|Abbott|Medtronic|Ginkgo Bioworks|Natera|Intuitive|Absci|Insitro|ArsenalBio|Relay Therapeutics|Beam Therapeutics|Generate Biomedicines|Veracyte)$/],
  [FIN, /^(Jane Street|Jump Trading|IMC|Akuna Capital|AQR|Schonfeld|Point72|Virtu Financial|Tower Research Capital|Squarepoint Capital|WorldQuant|PDT Partners|Flow Traders|William Blair|Lincoln International|Voleon|Blackstone|BlackRock|State Street|T\. Rowe Price|Fidelity|Vanguard|Prudential|Capital One|Robinhood)$/],
  [ENG, /^(Anduril|Rocket Lab|SpaceX|Astranis|Hermeus|Skydio|Lucid Motors|Planet|Ursa Major|Varda Space Industries|Formlabs|Lightmatter|Etched|Saronic|Waymo|Zoox|Nuro|Divergent|Epirus|Commonwealth Fusion Systems|Bosch|Western Digital|Wabtec|Intel|NVIDIA|AECOM)$/],
  [OPS, /^(Target)$/],
];
export function fieldOf(title, company = "") {
  const t = title.replace(/\bintern(ship)?s?\b/gi, " ");
  return FIELDS.find(([, re]) => re.test(t) || re.test(title))?.[0] ?? BY_COMPANY.find(([, re]) => re.test(company))?.[0] ?? ELSE;
}
const BUSINESS_FIRST = [MEDIA, FIN, SALES, STRAT, POLICY, PEOPLE, DESIGN, PRODUCT, OPS, DATA, SCI, ELSE, SOFT, ENG];

const tidy = (s = "") => s.replace(/\s+/g, " ").trim();
// Every board writes a place its own way: "CA, Santa Clara", "United States -
// Remote", "GA-Atlanta", "3105 N Mango Ave, Rialto,CA 92377". All become "City, ST".
const NAMES = STATE_NAMES.split("|"), CODES = STATES.replace("DC|", "").split("|");
const CODE = Object.fromEntries([...NAMES.map((n, i) => [n.toLowerCase(), CODES[i]]), ["district of columbia", "DC"], ["d.c.", "DC"], ["dc", "DC"]]);
const code = (s) => CODE[s.toLowerCase()] ?? (new RegExp(`^(${STATES})$`).test(s) ? s : null);
const CITY_STATE = { "new york city": "New York, NY", nyc: "New York, NY", "new york": "New York, NY", "san francisco": "San Francisco, CA", "los angeles": "Los Angeles, CA", chicago: "Chicago, IL", boston: "Boston, MA", seattle: "Seattle, WA", austin: "Austin, TX", denver: "Denver, CO", atlanta: "Atlanta, GA", miami: "Miami, FL", philadelphia: "Philadelphia, PA", "san diego": "San Diego, CA", "san jose": "San Jose, CA", "palo alto": "Palo Alto, CA", "mountain view": "Mountain View, CA" };
function onePlace(raw) {
  let w = tidy(raw.replace(/^[^,]*?>\s*/, "").replace(/ : .*$/, "").replace(/\(.*?\)/g, " ").replace(/\b(United States of America|United States|U\.S\.A?\.?|USA|US)\b/g, " ").replace(/\b\d{5}(-\d{4})?\b/g, " ").replace(/-\d+\s*$/, "")).replace(/^[-–,\s]+|[-–,\s]+$/g, "");
  if (/\bremote\b/i.test(w)) return "Remote, US";
  w = w.replace(new RegExp(`\\s(${STATE_NAMES}|${STATES}|District of Columbia|D\\.C\\.)$`, "i"), ", $1");
  const parts = w.split(/,| - |(?<=^[A-Z]{2})-/).map((p) => tidy(p).replace(/^[-–\s]+|[-–\s]+$/g, "")).filter(Boolean);
  // "NY, New York": the two letters are the state, the other is the city.
  const letters = parts.findIndex((p) => /^[A-Z]{2}$/.test(p) && code(p));
  const at = letters !== -1 ? letters : parts.findLastIndex((p) => code(p));
  if (at === -1) return CITY_STATE[parts[0]?.toLowerCase()] ?? parts.find((p) => !/^\d/.test(p)) ?? "";
  const st = code(parts[at]);
  const city = (parts[at - 1] && !/\d/.test(parts[at - 1]) ? parts[at - 1] : parts[at + 1] && !/\d/.test(parts[at + 1]) ? parts[at + 1] : null) ?? (st === "NY" && /^new york$/i.test(parts[at]) ? "New York" : null);
  // "San Francisco, New York" is two offices.
  if (letters === -1 && /^new york$/i.test(parts[at]) && CITY_STATE[city?.toLowerCase()] && !CITY_STATE[city.toLowerCase()].endsWith("NY")) return `${CITY_STATE[city.toLowerCase()]}; New York, NY`;
  if (!city) return st === "DC" ? "Washington, DC" : NAMES[CODES.indexOf(st)] ?? st;
  return `${city === city.toUpperCase() ? city.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase()) : city}, ${st}`;
}
export function placeOf(where = "") {
  const seen = [...new Set(where.split(/;|\|/).flatMap((w) => onePlace(w).split("; ")).filter(Boolean))];
  if (!seen.length) return "United States";
  return seen.length > 3 ? `${seen.slice(0, 2).join("; ")} and ${seen.length - 2} more` : seen.join("; ");
}

// ------------------------------------------------------------ the lists
const slug = (f) => f.toLowerCase().replace(/[^a-z]+/g, "-").replace(/-$/, "");
const cell = (s) => tidy(s).replace(/\|/g, "\\|");
function age(posted) {
  if (!posted) return "";
  const n = Math.max(0, Math.round((NOW - Date.parse(posted)) / 864e5));
  return n === 0 ? "today" : n === 1 ? "1 day" : `${n} days`;
}
function lists(data) {
  const by = Map.groupBy(data.jobs, (j) => j.field);
  const fields = BUSINESS_FIRST.filter((f) => by.has(f));
  const when = new Date(data.updated).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "America/New_York" });
  const top = [
    `**${data.jobs.length} internships at ${new Set(data.jobs.map((j) => j.company)).size} companies.** Updated ${when}.`,
    "",
    fields.map((f) => `[${f}](#${slug(f)}) (${by.get(f).length})`).join(" · "),
  ].join("\n");
  const tables = fields.map((f) =>
    [
      `### ${f}`,
      "",
      "| Company | Internship | Where | Up for | |",
      "|---|---|---|---|---|",
      ...by.get(f).map((j) => `| **${cell(j.company)}** | [${cell(j.title)}](${j.url}) | ${cell(j.where)} | ${age(j.posted)} | [Who to email](${SITE}/internships?at=${encodeURIComponent(j.id)}) |`),
    ].join("\n")
  );
  const readme = readFileSync("README.md", "utf8");
  const put = (text, name, body) => text.replace(new RegExp(`(<!-- ${name} -->)[\\s\\S]*?(<!-- /${name} -->)`), `$1\n${body}\n$2`);
  writeFileSync("README.md", put(put(readme, "top", top), "lists", tables.join("\n\n")));
}

// ------------------------------------------------------------ one run
// Some companies' own pages need the job's number in the link (?gh_jid=...);
// anything that only says where a visitor came from goes.
export function plain(link) {
  const u = new URL(link);
  for (const k of [...u.searchParams.keys()]) if (/^(utm_|gh_src|lever-source|source|src|ref)/i.test(k)) u.searchParams.delete(k);
  return u.href;
}
export const stillGood = (j, now = NOW) => !!j.checked && now - Date.parse(j.checked) <= 7 * 864e5;
export const idOf = (url) => createHash("sha1").update(url).digest("hex").slice(0, 10);

async function main() {
  const file = "internships.json";
  const before = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : { jobs: [] };
  if (process.argv.includes("--lists")) return lists(before);
  const boards = JSON.parse(readFileSync("boards.json", "utf8"));
  const jobs = [];
  let down = 0;
  await Promise.all(
    Object.entries(Object.groupBy(boards, (b) => b.ats)).map(async ([ats, list]) => {
      for (const b of list) {
        const rows = await read[ats](b);
        // A board that didn't answer keeps what it had, for a week at most: after
        // that nobody knows if those postings are still up.
        if (!rows) {
          down++;
          jobs.push(...before.jobs.filter((j) => j.board === `${ats}:${b.slug}` && stillGood(j)));
        } else
          for (const j of rows.filter(keep)) {
            const url = plain(j.url);
            const known = before.jobs.find((x) => x.url === url);
            jobs.push({ id: idOf(url), company: b.name, title: tidy(j.title), field: fieldOf(j.title, b.name), where: placeOf(j.where), posted: (known?.posted ?? j.posted ?? NOW.toISOString()).slice(0, 10), url, board: `${ats}:${b.slug}`, checked: NOW.toISOString().slice(0, 10) });
          }
        await wait(PACE[ats]);
      }
    })
  );
  // One line for the same job posted twice, newest first.
  const seen = new Set();
  const unique = jobs
    .sort((a, b) => b.posted.localeCompare(a.posted) || a.company.localeCompare(b.company) || a.title.localeCompare(b.title))
    .filter((j) => { const k = `${j.company}|${j.title}|${j.where}`.toLowerCase(); return !seen.has(k) && seen.add(k); });
  // A bad day (no network, a service down) never empties the list.
  if (unique.length < before.jobs.length * 0.5) throw new Error(`Only ${unique.length} found, ${before.jobs.length} before. Left as it was.`);
  const data = { updated: NOW.toISOString(), jobs: unique };
  writeFileSync(file, `${JSON.stringify(data, null, 1)}\n`);
  lists(data);
  console.log(`${unique.length} internships from ${boards.length} boards, ${down} didn't answer${enough.size ? `, left alone until tomorrow: ${[...enough].join(", ")}` : ""}`);
}
if (process.argv[1]?.endsWith("update.mjs")) await main();
