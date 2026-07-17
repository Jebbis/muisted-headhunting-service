// Seed the curated guild list: resolve each by name+realm+region and upsert as pending.
// Cheap (~1 pt each). Ingestion happens later on demand. Run: npm run seed:guilds -w @wcl/backend
import { prisma } from "../db.js";
import { getRateLimitData, logRateLimit } from "../wcl/client.js";
import { addGuildByName } from "../wcl/resolveGuild.js";

// name, realm (display), region. `(r)` suffixes already stripped from the source table.
const GUILDS: Array<[string, string, string]> = [
  ["Tony Halme Pro Skater", "Stormreaver", "EU"],
  ["Slack", "Stormreaver", "EU"],
  ["Muisted", "Stormreaver", "EU"],
  ["Forbidden", "Vashj", "EU"],
  ["Noni", "Stormreaver", "EU"],
  ["Tuju", "Kazzak", "EU"],
  ["TURBO SAAB", "Stormreaver", "EU"],
  ["Kultzipuppelit", "Stormreaver", "EU"],
  ["HinausYhtiö", "Twisting Nether", "EU"],
  ["TURTLES KIMBLE", "Tarren Mill", "EU"],
  ["Kilta", "Ravencrest", "EU"],
  ["Näkijän taru", "Bloodfeather", "EU"],
  ["Beyond Harmless", "Sylvanas", "EU"],
  ["käsipainoilla bodaus", "Stormreaver", "EU"],
  ["LkaksP Issue", "Stormreaver", "EU"],
  ["IHAN SAMA", "Stormreaver", "EU"],
  ["Saunan Taakse", "Stormreaver", "EU"],
  ["Kaaos", "Argent Dawn", "EU"],
  ["Winland", "Silvermoon", "EU"],
  ["Mallun Punane", "Stormreaver", "EU"],
  ["Hakkapeliitta", "Darkspear", "EU"],
  ["Sisu", "Draenor", "EU"],
  ["Intervention", "Stormreaver", "EU"],
  ["Kukko", "Stormscale", "EU"],
  ["Taikaolennot", "Outland", "EU"],
  ["Original Double Salted", "Stormreaver", "EU"],
  ["Korruptio", "Stormreaver", "EU"],
  ["Lakko", "Defias Brotherhood", "EU"],
  ["Ninjapartio", "Darksorrow", "EU"],
  ["Twilight Sentinels", "Ravencrest", "EU"],
  ["Härdelli", "Twisting Nether", "EU"],
  ["Napalmikuolema", "Zenedar", "EU"],
  ["Gifu", "Al'Akir", "EU"],
  ["Naava", "Frostwhisper", "EU"],
  ["Kohmelo", "Wildhammer", "EU"],
  ["Valiojoukko", "Argent Dawn", "EU"],
  ["Finnish Brute Force", "Aszune", "EU"],
  ["Slummatti", "Chamber of Aspects", "EU"],
  ["Kuura", "Argent Dawn", "EU"],
  ["Under the Stones", "Daggerspine", "EU"],
  ["Defile", "Stormreaver", "EU"],
  ["Kessutauko", "Frostwhisper", "EU"],
  ["Pro Finlandia", "Silvermoon", "EU"],
  ["Routa", "Stormreaver", "EU"],
  ["Univelka", "Tarren Mill", "EU"],
  ["graveyard momentum", "Stormreaver", "EU"],
  ["Pari Pelikaljaa", "Stormreaver", "EU"],
  ["VMTL", "Twisting Nether", "EU"],
  ["Synergia", "Outland", "EU"],
  ["Pimento", "Twisting Nether", "EU"],
  ["Nave", "Kazzak", "EU"],
  ["Karanteeni", "Ravencrest", "EU"],
  ["Finlandia", "Wildhammer", "EU"],
  ["YARR", "Deathwing", "EU"],
  ["Päiväkoti", "Silvermoon", "EU"],
  ["Traditio", "Draenor", "EU"],
  ["Olohuone", "Stormreaver", "EU"],
];

async function main(): Promise<void> {
  logRateLimit("start", await getRateLimitData());
  const failed: Array<{ name: string; realm: string; reason: string }> = [];
  let created = 0;
  let updated = 0;

  for (const [name, realm, region] of GUILDS) {
    try {
      const r = await addGuildByName(name, realm, region);
      if (r.created) created += 1;
      else updated += 1;
      console.log(`  ✓ ${name} @ ${realm} → id ${r.wclId}${r.created ? "" : " (existing)"}`);
    } catch (e) {
      const reason = (e as Error).message;
      failed.push({ name, realm, reason });
      console.log(`  ✗ ${name} @ ${realm} — ${reason}`);
    }
  }

  console.log(`\n=== done: ${created} added, ${updated} updated, ${failed.length} failed ===`);
  if (failed.length) {
    console.log("FAILED (fix name/realm and re-run, or add by wclId):");
    failed.forEach((f) => console.log(`  - ${f.name} @ ${f.realm}`));
  }
  const total = await prisma.guild.count();
  console.log(`total guilds tracked: ${total}`);
  logRateLimit("end", await getRateLimitData());
}

main()
  .then(() => prisma.$disconnect())
  .then(() => process.exit(0))
  .catch(async (e) => {
    console.error("SEED FAILED:", (e as any)?.response?.errors ?? (e as any)?.message ?? e);
    await prisma.$disconnect();
    process.exit(1);
  });
