import { signupMode } from '@/lib/signup-mode';
import { RegisterForm } from './register-form';

export default function RegisterPage() {
  return <RegisterForm inviteOnly={signupMode() === 'invite'} />;
}
