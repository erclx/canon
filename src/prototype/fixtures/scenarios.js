window.SCENARIOS = [
  {
    name: 'Two are added',
    where: 'Main',
    run: () => {
      document.getElementById('add').click()
      document.getElementById('add').click()
    },
  },
  { name: 'The header is marked', where: 'Header', run: () => {} },
  { name: 'Nothing is added', run: () => {} },
  { name: 'One is added', where: 'Main', run: () => {} },
  { name: 'Never offered', where: 'Footer', when: () => false, run: () => {} },
]
