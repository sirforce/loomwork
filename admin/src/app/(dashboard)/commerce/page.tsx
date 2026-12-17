import { redirect } from 'next/navigation';

// The Commerce group has no overview page yet; open the orders.
export default function CommerceIndex() {
  redirect('/commerce/orders');
}
