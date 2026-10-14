# Using SSH keys with GitHub

This guide explains how to create an Ed25519 SSH key, add it to GitHub, and choose
which key `git pull` uses. The commands are written for Linux/macOS shells.

## How SSH keys work

An SSH key pair has two files:

- The **private key** (for example, `~/.ssh/id_ed25519_work`) stays on your server.
  Never send it to anyone or upload it to GitHub.
- The **public key** (the same filename ending in `.pub`) is added to your GitHub
  account.

GitHub uses the key pair to authenticate Git operations such as `git pull` and
`git push`. A key's **passphrase** encrypts and unlocks the private key on your
server; it is not your GitHub password. GitHub does not accept account passwords
for Git operations over HTTPS.

The GitHub account that owns the public key must also have permission to access
the repository. For a private repository, accept the repository invitation while
signed in to that account.

## 1. Generate a key

Use a distinct filename for each key/account. This avoids overwriting another key:

```bash
ssh-keygen -t ed25519 -C "your-email@example.com" -f ~/.ssh/id_ed25519_work
```

When prompted, enter a passphrase to protect the private key, or press Enter for
no passphrase. If the target filename already exists, stop and choose another
filename unless you intentionally want to replace that key.

The command creates:

```text
~/.ssh/id_ed25519_work       # private key: keep secret
~/.ssh/id_ed25519_work.pub   # public key: add to GitHub
```

## 2. Add the public key to GitHub

Print the public key:

```bash
cat ~/.ssh/id_ed25519_work.pub
```

Copy the entire output. On GitHub, open **Settings → SSH and GPG keys → New SSH
key**, give it a descriptive title (for example, `Work server`), paste the public
key, and save it. Add the `.pub` file's contents only; never paste or upload the
private key.

If the repository belongs to an organization that enforces SAML SSO, authorize
the key for that organization from the SSH keys settings page.

## 3. Check the repository's remote

From the project directory, inspect its remotes:

```bash
git remote -v
```

SSH remotes look like `git@github.com:OWNER/REPOSITORY.git`. If the remote starts
with `https://`, SSH keys are not used. Change `origin` to the repository's SSH
URL (replace the placeholders):

```bash
git remote set-url origin git@github.com:OWNER/REPOSITORY.git
```

## 4. Choose a key for this project

The simplest option is a repository-local Git setting. Run this inside the
project directory, using the path to the private key (without `.pub`):

```bash
git config core.sshCommand "ssh -i $HOME/.ssh/id_ed25519_work -o IdentitiesOnly=yes"
```

This setting applies only to this repository. Now `git pull` will use that key:

```bash
git pull
```

If the key has a passphrase, SSH may prompt for it. For example, if your key is
`/home/ckwit/.ssh/id_ed25519_alanwong`, run:

```bash
git config core.sshCommand "ssh -i /home/ckwit/.ssh/id_ed25519_alanwong -o IdentitiesOnly=yes"
git pull
```

To see the repository-local setting:

```bash
git config --local --get core.sshCommand
```

To remove it and go back to SSH's default key selection:

```bash
git config --local --unset core.sshCommand
```

## Alternative: use SSH host aliases for multiple accounts

If you regularly use multiple GitHub accounts, add an alias for each identity to
`~/.ssh/config`. For example:

```sshconfig
Host github-work
    HostName github.com
    User git
    IdentityFile ~/.ssh/id_ed25519_work
    IdentitiesOnly yes

Host github-personal
    HostName github.com
    User git
    IdentityFile ~/.ssh/id_ed25519_personal
    IdentitiesOnly yes
```

Restrict the config file's permissions:

```bash
chmod 600 ~/.ssh/config
```

Set this project's remote to the alias for the account that has repository
access. For example:

```bash
git remote set-url origin git@github-work:OWNER/REPOSITORY.git
```

Then normal Git commands, including `git pull`, use the key configured for
`github-work`:

```bash
git pull
```

Use the alias in the remote URL consistently; the alias is what lets SSH choose
the matching key.

## Test the key and troubleshoot

Test an identity directly:

```bash
ssh -T -i ~/.ssh/id_ed25519_work -o IdentitiesOnly=yes git@github.com
```

For a configured alias, test the alias instead:

```bash
ssh -T git@github-work
```

GitHub should greet the GitHub username associated with the key. It may say that
it does not provide shell access; that is expected. If the greeting names the
wrong account, check the key path, the alias or repository-local `core.sshCommand`,
and which GitHub account the public key was added to.

Common errors:

- **`Enter passphrase for key ...`**: SSH is asking to unlock the named private
  key. If it names the wrong key, check `core.sshCommand` or the remote host
  alias. A passphrase prompt is not asking for your GitHub account password.
- **`Permission denied (publickey)`**: Confirm the public key is on the GitHub
  account with access to the repository, that the remote is an SSH URL, and that
  SSH is selecting the intended private key.
- **`Invalid username or token`**: The remote is probably HTTPS and SSH keys are
  not being used. Check `git remote -v`; use the SSH URL, or use a personal
  access token for HTTPS.
- **Host authenticity prompt on first connection**: Verify the host is
  `github.com` before accepting it. SSH records accepted host keys in
  `~/.ssh/known_hosts`.

You can safely share a public key with GitHub. Never share the private key or its
passphrase. If a private key is exposed, remove its public key from GitHub and
replace the key pair.
