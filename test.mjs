// node test.mjs
import assert from "node:assert/strict";
import { fieldOf, idOf, inUS, keep, placeOf, plain, stillGood } from "./update.mjs";

const job = (title, where = "New York, NY", posted = "2026-11-02T00:00:00Z", more = {}) => ({ title, where, posted, ...more });
for (const t of ["Marketing Intern, Summer 2027", "2027 Summer Analyst, Investment Banking", "Legal Intern", "Engineering Co-op (Spring 2027)", "Internal Communications Intern"]) assert.ok(keep(job(t)), `kept: ${t}`);
for (const t of ["Marketing Intern, Summer 2026", "Internal Auditor", "International Sales Manager", "Internship Program Manager", "Pharmacy Intern", "Fall Marketing Intern", "Marketing Manager"]) assert.ok(!keep(job(t)), `left out: ${t}`);
assert.ok(!keep(job("Marketing Intern", "London, UK")), "outside the US");
assert.ok(!keep(job("Marketing Intern", "New York, NY", "2026-03-01T00:00:00Z")), "no year, and up since the spring before");
assert.ok(!keep(job("Marketing Intern", "New York, NY", null, { old: true })), "no year, and older than a month");

assert.ok(inUS("San Francisco, California, United States") && inUS("Remote - US") && inUS("London; New York, NY") && inUS("Devens, MA"));
assert.ok(!inUS("Bengaluru, India") && !inUS("Toronto, Ontario, Canada") && !inUS("Paris, France") && !inUS("Remote"));

assert.equal(placeOf("San Francisco, California; New York, NY (HQ)"), "San Francisco, CA; New York, NY");
for (const [raw, place] of [
  ["Remote, United States", "Remote, US"], ["United States - Remote", "Remote, US"], ["CA, Santa Clara", "Santa Clara, CA"], ["United States, TN, Nashville", "Nashville, TN"], ["Cary,North Carolina", "Cary, NC"], ["Burlington Massachusetts", "Burlington, MA"],
  ["Hartford, CONNECTICUT, United States", "Hartford, CT"], ["3105 N Mango Ave, Rialto,CA 92377-4901", "Rialto, CA"], ["GA-Atlanta", "Atlanta, GA"], ["US-CA-Menlo Park", "Menlo Park, CA"], ["US-CA-Campbell-254", "Campbell, CA"], ["California - South San Francisco", "South San Francisco, CA"], ["New York City", "New York, NY"], ["Austin; New York City", "Austin, TX; New York, NY"],
  ["Washington, District of Columbia", "Washington, DC"], ["Washington, DC", "Washington, DC"], ["Maryland", "Maryland"], ["New York, New York, United States", "New York, NY"], ["Los Angeles", "Los Angeles, CA"], ["United States", "United States"], ["Chicago, IL 60607", "Chicago, IL"], ["United States, NY, New York", "New York, NY"], ["New York, NY", "New York, NY"], ["San Francisco, New York", "San Francisco, CA; New York, NY"],
]) assert.equal(placeOf(raw), place, raw);
assert.equal(placeOf("A, NY; B, NY; C, NY; D, NY"), "A, NY; B, NY and 2 more");

for (const [t, f] of [
  ["Brand Marketing Intern", "Marketing, media and communications"], ["Software Engineer Intern", "Software and IT"], ["Finance Summer Analyst", "Finance and accounting"], ["Legal Intern", "Policy, legal and nonprofit"],
  ["Talent Acquisition Intern", "People and HR"], ["Mechanical Engineering Intern", "Engineering and hardware"], ["Data Science Intern", "Data and analytics"], ["Graphic Design Intern", "Design and creative"], ["Supply Chain Intern", "Operations and supply chain"], ["Legal Intern, Tax", "Policy, legal and nonprofit"], ["Intern - Electroplating & Thin-Film Materials", "Engineering and hardware"], ["People Partner Intern", "People and HR"], ["Experience Researcher Intern", "Design and creative"], ["Research Intern: Multimodal Foundation Models for Healthcare", "Software and IT"], ["Intern, State Community Organizer", "Policy, legal and nonprofit"], ["Investigative & Consumer News Intern", "Marketing, media and communications"], ["Grad Intern - Biophysical Assay Technology", "Science and health"],
]) assert.equal(fieldOf(t), f, t);
assert.equal(fieldOf("Maryland Internship", "Common Cause"), "Policy, legal and nonprofit");
assert.equal(plain("https://x.com/careers?gh_jid=12&utm_source=a&gh_src=b"), "https://x.com/careers?gh_jid=12");
assert.equal(idOf("https://x.com/1"), idOf("https://x.com/1"));
assert.notEqual(idOf("https://x.com/1"), idOf("https://x.com/2"));
assert.ok(stillGood({ checked: "2026-12-27" }, Date.parse("2027-01-02")) && !stillGood({ checked: "2026-12-27" }, Date.parse("2027-01-05")) && !stillGood({}));
console.log("all good");
