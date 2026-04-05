export const notFound = (req, res, next) => {
  res.status(404).json({ ok: false, message: 'Route not found' });
};

export const errorHandler = (err, req, res, _next) => {
  const status = err.status || 500;
  res.status(status).json({
    ok: false,
    message: err.message || 'Unexpected error',
  });
};
