'use client';

import { useParams } from 'next/navigation';
import { OrderDetail } from '@/components/commerce/order-detail';
import { Toaster } from '@/components/ui/toaster';

export default function OrderPage() {
  const { id } = useParams<{ id: string }>();
  return (
    <>
      <OrderDetail id={id} />
      <Toaster />
    </>
  );
}
