import type { OrderDocument } from './order.types.js';

// Expose only Buyer-safe Order information.
// Never expose private storage keys, Seller IDs,
// Seller earnings or Platform commission.
export function serializeBuyerOrder(order: OrderDocument) {
  return {
    id: order._id.toHexString(),

    orderNumber: order.orderNumber,

    items: order.items.map((item) => ({
      productId: item.productId,

      productName: item.productName,

      category: item.category,

      shortDescription: item.shortDescription,

      thumbnailUrl: item.thumbnailUrl,

      fileType: item.fileType,

      seller: {
        name: item.seller.sellerName,
      },

      quantity: item.quantity,

      regularUnitPrice: item.regularUnitPrice,

      discountUnitPrice: item.discountUnitPrice,

      unitPrice: item.unitPrice,

      lineTotal: item.lineTotal,
    })),

    itemCount: order.itemCount,

    currency: order.currency,

    subtotal: order.subtotal,

    total: order.total,

    orderStatus: order.orderStatus,

    paymentStatus: order.paymentStatus,

    createdAt: order.createdAt,

    updatedAt: order.updatedAt,

    expiresAt: order.expiresAt,
  };
}
