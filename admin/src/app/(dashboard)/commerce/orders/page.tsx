'use client';

import { OrdersList } from '@/components/commerce/orders-list';
import { Toaster } from '@/components/ui/toaster';

export default function OrdersPage() {
  return (
    <>
      <OrdersList />
      <Toaster />
    </>
  );
}
