import { MatchRecord } from '../shared/types.js';
import { hashPassword } from './auth.js';
import { AppConfig } from './config.js';
import { DatabaseRepository } from './db/index.js';

export function buildDemoMatch(): MatchRecord {
  const now = new Date().toISOString();
  return {
    id: 'demo',
    title: 'India vs Australia · 3rd T20I',
    venue: 'Wankhede Stadium, Mumbai',
    format: 'T20 (5-Over Blitz Loop)',
    maxOvers: 5,
    status: 'live',
    teamA: {
      code: 'IND',
      name: 'India',
      color: '#2563eb',
      players: [
        'Rohit Sharma',
        'Yashasvi Jaiswal',
        'Virat Kohli',
        'Suryakumar Yadav',
        'Hardik Pandya',
        'Rinku Singh',
        'Rishabh Pant',
        'Axar Patel',
        'Jasprit Bumrah',
        'Arshdeep Singh',
        'Kuldeep Yadav',
      ],
      bowlers: ['Jasprit Bumrah', 'Arshdeep Singh', 'Hardik Pandya', 'Kuldeep Yadav', 'Axar Patel'],
    },
    teamB: {
      code: 'AUS',
      name: 'Australia',
      color: '#eab308',
      players: [
        'Travis Head',
        'Mitchell Marsh',
        'Glenn Maxwell',
        'Josh Inglis',
        'Marcus Stoinis',
        'Tim David',
        'Matthew Wade',
        'Pat Cummins',
        'Mitchell Starc',
        'Josh Hazlewood',
        'Adam Zampa',
      ],
      bowlers: ['Mitchell Starc', 'Pat Cummins', 'Josh Hazlewood', 'Adam Zampa', 'Glenn Maxwell'],
    },
    battingFirst: 'A',
    lastSeq: 0,
    currentInnings: 1,
    target: null,
    resultText: null,
    startedAt: now,
    updatedAt: now,
  };
}

export async function seedDatabase(repo: DatabaseRepository, config: AppConfig): Promise<void> {
  // Always ensure the always-live demo match exists
  await repo.upsertMatch(buildDemoMatch());

  // Seed a second match for list variety (controlled manually by admin)
  const now = new Date().toISOString();
  await repo.upsertMatch({
    id: 'eng-sa',
    title: 'England vs South Africa · T20 Showcase',
    venue: 'Lord’s, London',
    format: 'T20 (20 Overs)',
    maxOvers: 20,
    status: 'upcoming',
    teamA: {
      code: 'ENG',
      name: 'England',
      color: '#dc2626',
      players: [
        'Phil Salt',
        'Jos Buttler',
        'Will Jacks',
        'Harry Brook',
        'Liam Livingstone',
        'Moeen Ali',
        'Sam Curran',
        'Jofra Archer',
        'Adil Rashid',
        'Mark Wood',
        'Reece Topley',
      ],
      bowlers: ['Jofra Archer', 'Mark Wood', 'Adil Rashid', 'Sam Curran', 'Reece Topley'],
    },
    teamB: {
      code: 'SA',
      name: 'South Africa',
      color: '#16a34a',
      players: [
        'Quinton de Kock',
        'Reeza Hendricks',
        'Aiden Markram',
        'Heinrich Klaasen',
        'David Miller',
        'Tristan Stubbs',
        'Marco Jansen',
        'Kagiso Rabada',
        'Anrich Nortje',
        'Keshav Maharaj',
        'Tabraiz Shamsi',
      ],
      bowlers: ['Kagiso Rabada', 'Anrich Nortje', 'Marco Jansen', 'Keshav Maharaj', 'Tabraiz Shamsi'],
    },
    battingFirst: 'A',
    lastSeq: 0,
    currentInnings: 1,
    target: null,
    resultText: null,
    startedAt: now,
    updatedAt: now,
  });

  // Seed admin account if missing
  const existingAdmin = await repo.findUserByEmail(config.adminEmail);
  if (!existingAdmin) {
    await repo.createUser({
      email: config.adminEmail,
      name: 'Match Admin',
      passwordHash: hashPassword(config.adminPassword),
      role: 'admin',
    });
  }
}
