import { Router } from 'express';

const router = Router();

router.get('/', (_request, response) => {
  return response.status(200).json({
    success: true,
    message: 'PixelMart API is running.',

    data: {
      status: 'healthy',
      timestamp: new Date().toISOString(),
      uptime: Math.floor(process.uptime()),
    },
  });
});

export default router;
