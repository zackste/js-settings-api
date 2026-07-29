/**
 * Simple HTTP server for testing purposes. It attempts to only serve files nested under this project's root directory,
 * and will return a 403 error if a request attempts to access files outside of that directory.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

let defaultPort = 8080;
const defaultServerRoot = path.resolve(import.meta.dirname, '..');
// let serverRoot = defaultServerRoot;

function setValue<T>(target: StartInfoDatum<T>, value: T): void {
  target.value = value;
  target.isSet = true;
}

type StartInfoDatum<out T> = {
  args: string[]
  description: string
  isRequired: boolean
  isSet: boolean
  setter?(value: string): void
  value: T
  validator?(value: T): boolean
}
type StartInfoDatumBoolean = StartInfoDatum<boolean> & {
  isFlag?: boolean
}
type StartInfoData = {
  serverRoot: StartInfoDatum<string>
  port: StartInfoDatum<number>
  hostname: StartInfoDatum<string>
  textOnly: StartInfoDatumBoolean
}
const startInfo: StartInfoData = {
  "serverRoot": {
    "args": ['-R', '--server-root'],
    "description": "Specify the root directory for files to serve.",
    "isRequired": false,
    "isSet": false,
    "value": defaultServerRoot,
    "validator": (value: string) =>
      typeof value === 'string' && value.length > 0 && fs.existsSync(value) && fs.statSync(value).isDirectory()
  },
  "port": {
    "args": ['-P', '--port'],
    "description": "Specify the server port number.",
    "isRequired": false,
    "isSet": false,
    "value": defaultPort,
    setter(value: string) { setValue(this, Number(value)) }
  },
  "hostname": {
    "args": ['-H', '--hostname'],
    "description": "Specify the server host.",
    "isRequired": false,
    "isSet": false,
    "value": 'localhost',
    "validator": (value: string) =>
      typeof value === 'string' && value.length > 0 && /^[a-zA-Z0-9.-]+$/.test(value)
  },
  "textOnly": {
    "args": ['--text-files-only'],
    "description": "Only serve text-based files.",
    "isRequired": false,
    "isSet": false,
    "value": false,
    "isFlag": true
  }
}

let argMap = Object.fromEntries(
  Object.entries(startInfo).flatMap(([key, info]) =>
    info.args.map(arg =>
      [arg, key]
    )
  )
);
var setWithNextValue: StartInfoDatum<any> | null = null;
process.argv.slice(2).forEach(arg => {
  if (setWithNextValue) {
    if (!setWithNextValue.validator || setWithNextValue.validator(arg)) {
      if (setWithNextValue.setter) {
        setWithNextValue.setter(arg);
      }
      else {
        setWithNextValue.value = arg;
      }
    }
    else {
      console.error(`Invalid value for ${setWithNextValue.args[0]}: ${arg}\n\t${setWithNextValue.description}`);
      process.exit(1);
    }
    setWithNextValue = null;
  }
  else if (arg === '-h' || arg === '--help') {
    console.log('Usage:');
    Object.values(startInfo).forEach(entry => {
      console.log(`  ${entry.args.join('|')}${(entry as StartInfoDatumBoolean)?.isFlag ? '' : ' <value>'}\n\t${entry.isRequired ? 'Required: ' : 'Optional: '}${entry.description}`);
    });
    process.exit(0);
  }
  else {
    let matched = argMap[arg];
    if (matched) {
      const resolvedMatch = startInfo[matched as keyof typeof startInfo];
      if ((resolvedMatch as StartInfoDatumBoolean)?.isFlag) {
        setValue(resolvedMatch as StartInfoDatumBoolean, true);
      } else {
        setWithNextValue = resolvedMatch;
      }
    }
    else {
      console.error(`Unknown argument: ${arg}`);
      process.exit(1);
    }
  }
});
if (setWithNextValue) {
  console.error(`Missing value for ${(<StartInfoDatum<any>>setWithNextValue).args[0]}.\n${(<StartInfoDatum<any>>setWithNextValue).description}`);
  process.exit(1);
}

let firstMissingRequiredValue =
  Object.values(startInfo).filter(entry =>
    entry.isRequired && !entry.isSet
  ).shift()
if (firstMissingRequiredValue) {
  console.error(`${firstMissingRequiredValue.args[0]} is required.\n${firstMissingRequiredValue.description}`);
  process.exit(1);
}


http.createServer((req, res) => {
  let reqUrl = new URL(req.url || '', `http://${startInfo.hostname.value}:${startInfo.port.value}`);
  let filePath = path.resolve(startInfo.serverRoot.value, path.join('.', reqUrl.pathname));
  console.info(`Req path: ${filePath}`);

  if (path.relative(startInfo.serverRoot.value, filePath).startsWith('..')) {
    console.warn(`  Req fail: Access denied`);
    res.writeHead(403, { 'Content-Type': 'text/plain' });
    res.end('Access denied\n');
    return;
  }
  if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
    filePath = path.join(filePath, 'index.html');
    console.info(`  Resolving directory req to: ${reqUrl.pathname}/index.html`);
  }
  if (!fs.existsSync(filePath)) {
    console.warn(`  Req fail: File not found`);
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('File not found\n');
    return;
  }
  fs.readFile(filePath, (err, data) => {
    if (err) {
      console.warn(`  Req fail: Internal server error`);
      res.writeHead(500, { 'Content-Type': 'text/plain' });
      res.end('Internal server error\n');
      return;
    }
    let fileExtension = path.extname(filePath).toLowerCase();
    let contentType = 'text/plain';
    let isNonText = false;
    switch (fileExtension) {
      case '.html':
        contentType = 'text/html';
        break;
      case '.css':
        contentType = 'text/css';
        break;
      case '.js':
        contentType = 'application/javascript';
        break;
      case '.json':
        contentType = 'application/json';
        isNonText = true;
        break;
      case '.png':
        contentType = 'image/png';
        isNonText = true;
        break;
      case '.jpg':
      case '.jpeg':
        contentType = 'image/jpeg';
        isNonText = true;
        break;
      case '.gif':
        contentType = 'image/gif';
        isNonText = true;
        break;
      default:
        res.writeHead(415, { 'Content-Type': 'text/plain' });
        res.end('Unsupported media type\n');
        return;
    }
    if (isNonText && startInfo.textOnly.value) {
      res.writeHead(415, { 'Content-Type': 'text/plain' });
      res.end('Unsupported media type\n');
      return;
    }
    res.writeHead(200, { 'Content-Type': contentType });
    res.end(data);
  });
}).listen(startInfo.port.value, startInfo.hostname.value, () => {
  console.log(`Server running at http://${startInfo.hostname.value}:${startInfo.port.value}/`);
});
