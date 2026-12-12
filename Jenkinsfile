// Document tools (crop / resize / watermark, combine images, images to PDF,
// text compare). Live site: https://www.image-picture.com on Cloudflare Workers
// (wrangler.jsonc), so this Jenkins job is disabled. It is kept to move the site
// back onto the test server if ever needed. Same pipeline as risegap-admin.
//
// Jenkins only ships the source: the image (incl. the Angular build in the
// Dockerfile's node stage) is built ON the test VM, which is arm64 too and
// has plenty of RAM - the Jenkins box (1.8 GB, no swap) got OOM-killed
// running `ng build` itself. Then `docker run`, published on 127.0.0.1:8082
// only. The host nginx would then terminate HTTPS on 443 for www.image-picture.com
// and proxy to it; point the Cloudflare DNS record at the server instead of the Worker.
//
// Jenkins credentials: test-server-ssh-key (SSH, user ubuntu) and
// test-server-ip (Secret text: the VM's IP). The repo is public and Cloudflare
// hides the origin, so the IP stays out of it.
pipeline {
  agent any

  triggers {
    githubPush()
  }

  environment {
    DEPLOY_PATH = "/home/ubuntu/jar/jenkins/deploy"
    REMOTE_IP = credentials('test-server-ip')
    SSH_CRED_ID = "test-server-ssh-key"
    SSH_USER = "ubuntu"
    APP_NAME = "doc-watermark"
    IMAGE_NAME = "doc-watermark:latest"
    SRC_TAR = "doc-watermark-src.tar.gz"
    BUILD_DIR = "/home/ubuntu/build/doc-watermark"
    PORT = "8082"
    PUBLIC_URL = "https://www.image-picture.com"
  }

  stages {
    stage('Test Server Guard') {
      when {
        anyOf {
          branch 'main'
          expression { env.GIT_BRANCH == 'origin/main' }
          triggeredBy 'UserIdCause'
        }
      }
      stages {
        stage('Prepare') {
          steps {
            checkout scm
          }
        }

        stage('Upload Source') {
          steps {
            sh "tar --exclude=.git --exclude=node_modules --exclude=dist --exclude=.angular -czf /tmp/${SRC_TAR} ."
            sshagent(credentials: ["${env.SSH_CRED_ID}"]) {
              sh "ssh -o StrictHostKeyChecking=no ${SSH_USER}@${REMOTE_IP} 'mkdir -p ${DEPLOY_PATH}'"
              sh "scp -o StrictHostKeyChecking=no /tmp/${SRC_TAR} ${SSH_USER}@${REMOTE_IP}:${DEPLOY_PATH}/${SRC_TAR}"
            }
            sh "rm -f /tmp/${SRC_TAR}"
          }
        }

        stage('Build & Deploy on Test Server') {
          steps {
            sshagent(credentials: ["${env.SSH_CRED_ID}"]) {
              sh """
              ssh -T -o StrictHostKeyChecking=no ${SSH_USER}@${REMOTE_IP} << EOF
                  set -e
                  rm -rf ${BUILD_DIR} && mkdir -p ${BUILD_DIR}
                  tar -xzf ${DEPLOY_PATH}/${SRC_TAR} -C ${BUILD_DIR}
                  rm -f ${DEPLOY_PATH}/${SRC_TAR}
                  docker build -t ${IMAGE_NAME} ${BUILD_DIR}
                  docker rm -f ${APP_NAME} || true
                  docker run -d \\
                      --name ${APP_NAME} \\
                      --restart unless-stopped \\
                      -p 127.0.0.1:${PORT}:8080 \\
                      ${IMAGE_NAME}
                  docker image prune -f
                  docker builder prune -f --filter until=72h
EOF
              """
            }
          }
        }

        stage('Health Check') {
          steps {
            script {
              // Health check goes through the public domain (Cloudflare), like real clients: no IP, --resolve or ssh.
              // www.image-picture.com is on Cloudflare Workers now (this job is disabled); if it moves back to a
              // server, nginx answers /healthz itself, so the same check covers both.
              def HEALTH_URL = "${env.PUBLIC_URL}/healthz"
              retry(10) {
                sleep 5
                def status = sh(script: "curl -s --max-time 10 -o /dev/null -w '%{http_code}' ${HEALTH_URL} || echo failed", returnStdout: true).trim()
                if (status != '200') {
                  error "${HEALTH_URL} not healthy yet (HTTP ${status}). Check: docker logs ${APP_NAME}"
                }
              }
            }
          }
        }
      }
    }
  }

  post {
    failure { echo "Document tools deployment failed!" }
    success { echo "Document tools deployed: ${env.PUBLIC_URL}" }
  }
}
