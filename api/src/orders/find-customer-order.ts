import { NotFoundException } from '@nestjs/common';
import { normalisePhone } from '../common/phone';
import type { PrismaService } from '../prisma/prisma.service';

/**
 * Finds an order for a customer, who has to know both its number and its phone.
 *
 * The answer is the same whether the number or the phone is wrong, so it never
 * tells a stranger that an order exists.
 */
export async function findCustomerOrder(
  prisma: PrismaService,
  orderNumber: string,
  phone: string,
) {
  const number = orderNumber.trim().toUpperCase();
  const contactPhone = normalisePhone(phone);
  const order =
    contactPhone && /^GG-[A-Z0-9]+$/.test(number)
      ? await prisma.order.findFirst({
          where: { orderNumber: number, contactPhone },
          include: {
            items: { select: { isHeavy: true, unitPriceEgp: true } },
            payments: { orderBy: { id: 'asc' } },
            refunds: true,
            statusHistory: { orderBy: { id: 'asc' } },
          },
        })
      : null;
  if (!order) {
    throw new NotFoundException(
      'No order was found with this order number and phone number.',
    );
  }
  return order;
}
