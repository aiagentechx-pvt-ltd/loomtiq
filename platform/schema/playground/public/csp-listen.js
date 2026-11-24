window.__csp = []
document.addEventListener('securitypolicyviolation', (event) => {
  window.__csp.push(
    [event.violatedDirective, event.blockedURI, event.sourceFile, event.lineNumber, event.sample].join(' '),
  )
})
