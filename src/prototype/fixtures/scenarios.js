window.SCENARIOS = [
  {
    name: 'Two are added',
    where: 'Main',
    run: () => {
      document.getElementById('add').click()
      document.getElementById('add').click()
    },
  },
  { name: 'Never offered', when: () => false, run: () => {} },
]
