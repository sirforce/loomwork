/**
 * CLI Script to create a super admin user
 * Usage: pnpm admin:create
 *
 * This script creates a super admin user by:
 * 1. Calling the BetterAuth signup API to create the user with proper password hashing
 * 2. Updating the user to be a super admin in the database
 */

import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
import { existsSync } from 'fs';
import * as readline from 'readline';

// tsx does not load env files; mirror Next.js precedence (.env.local wins)
for (const file of ['.env.local', '.env']) {
  if (existsSync(file)) process.loadEnvFile(file);
}

if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL is not set (checked .env.local and .env)');
  process.exit(1);
}

const prisma = new PrismaClient({
  adapter: new PrismaPg(new Pool({ connectionString: process.env.DATABASE_URL })),
});

const ADMIN_URL = process.env.ADMIN_URL || 'http://localhost:3801';

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
});

function question(prompt: string): Promise<string> {
  return new Promise((resolve) => {
    rl.question(prompt, resolve);
  });
}

async function main() {
  console.log('');
  console.log('🔐 CMS Super Admin Bootstrap');
  console.log('============================');
  console.log('');
  console.log('This will create a super admin user who can manage all tenants and users.');
  console.log('');
  console.log(`Note: The Admin UI must be running at ${ADMIN_URL}`);
  console.log('');

  // Check if super admin already exists
  const existingAdmin = await prisma.user.findFirst({
    where: { isSuperAdmin: true },
  });

  if (existingAdmin) {
    console.log(`⚠️  A super admin already exists: ${existingAdmin.email}`);
    console.log(`   Name: ${existingAdmin.name || '(not set)'}`);
    console.log('');
    const proceed = await question('Create another super admin? (y/N): ');
    if (proceed.toLowerCase() !== 'y') {
      console.log('\nAborted.');
      process.exit(0);
    }
    console.log('');
  }

  // Collect email
  const email = await question('Email: ');
  if (!email || !email.includes('@')) {
    console.error('\n❌ Invalid email address');
    process.exit(1);
  }

  // Check if email already exists
  const existingUser = await prisma.user.findUnique({
    where: { email },
  });

  if (existingUser) {
    console.log('\n⚠️  A user with this email already exists.');
    if (!existingUser.isSuperAdmin) {
      const makeAdmin = await question('Make this user a super admin? (y/N): ');
      if (makeAdmin.toLowerCase() === 'y') {
        await prisma.user.update({
          where: { email },
          data: { isSuperAdmin: true },
        });
        console.log('\n✅ User has been promoted to super admin');
      } else {
        console.log('\nAborted.');
      }
    } else {
      console.log('   This user is already a super admin.');
    }
    process.exit(0);
  }

  // Collect name
  const name = await question('Name: ');

  // Collect password
  const password = await question('Password (min 12 chars): ');
  if (password.length < 12) {
    console.error('\n❌ Password must be at least 12 characters');
    process.exit(1);
  }

  const confirmPassword = await question('Confirm password: ');
  if (password !== confirmPassword) {
    console.error('\n❌ Passwords do not match');
    process.exit(1);
  }

  // Create user via BetterAuth signup API
  console.log('\nCreating user via BetterAuth...');

  try {
    const response = await fetch(`${ADMIN_URL}/api/auth/sign-up/email`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        // BetterAuth rejects requests without a trusted Origin (CSRF protection)
        Origin: ADMIN_URL,
        // Invite-only sign-up: the provisioning secret marks this as a bootstrap create
        ...(process.env.PROVISIONING_SECRET?.trim()
          ? { 'x-loomwork-bootstrap-signup': process.env.PROVISIONING_SECRET.trim() }
          : {}),
      },
      body: JSON.stringify({
        email,
        password,
        name: name || undefined,
      }),
    });

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`Signup failed: ${error}`);
    }

    const result = await response.json();

    // Update user to be super admin
    await prisma.user.update({
      where: { id: result.user.id },
      data: {
        isSuperAdmin: true,
        emailVerified: true,
      },
    });

    console.log('');
    console.log('✅ Super admin created successfully!');
    console.log(`   ID: ${result.user.id}`);
    console.log(`   Email: ${result.user.email}`);
    console.log(`   Name: ${result.user.name || '(not set)'}`);
    console.log('');
    console.log('You can now log in at your Admin UI.');
    console.log('');
  } catch (error) {
    if (error instanceof Error && error.message.includes('fetch')) {
      console.error('\n❌ Could not connect to Admin UI.');
      console.error(`   Make sure the Admin UI is running at ${ADMIN_URL}`);
      console.error('   Start it with: pnpm dev');
    } else {
      throw error;
    }
    process.exit(1);
  }
}

main()
  .catch((e) => {
    console.error('\nError:', e.message || e);
    process.exit(1);
  })
  .finally(async () => {
    rl.close();
    await prisma.$disconnect();
  });
