const accounts = [
  ['admin@routeshare.dev', 'Admin@12345'],
  ['driver@routeshare.dev', 'Driver@12345'],
  ['passenger@routeshare.dev', 'Passenger@12345'],
];

const query = `
  mutation SignIn($input: SignInInput!) {
    signIn(input: $input) {
      accessToken
      user { fullName role isDriverApproved email phone }
    }
  }
`;

async function main() {
  for (const [email, password] of accounts) {
    const res = await fetch('http://localhost:3000/graphql', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query, variables: { input: { identifier: email, password } } }),
    });
    const json = await res.json();
    if (json.errors) {
      console.log(`${email} -> ERROR: ${json.errors[0].message}`);
    } else {
      console.log(`${email} -> OK`, json.data.signIn.user);
    }
  }
}

main().catch(console.error);
