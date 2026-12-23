it('#1175 TC2 runs the specs in the test environment, whatever a local .env file says', () => {
  expect(process.env['NODE_ENV']).toBe('test');
});
