import { redirect } from 'next/navigation';

export default function Home() {
  // Redirect to dashboard - the dashboard layout handles auth redirect
  redirect('/dashboard');
}
