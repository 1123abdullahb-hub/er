const dialog = document.querySelector("#create-dialog");
const openCreate = document.querySelector("#open-create");
const closeCreate = document.querySelector("#close-create");
const createForm = document.querySelector("#create-form");
const createStatus = document.querySelector("#create-status");
const tabContent = document.querySelector("#tab-content");
const composer = document.querySelector("#composer");
const messageInput = document.querySelector("#message-input");
const searchInput = document.querySelector("#community-search");
const loginDialog = document.querySelector("#login-dialog");
const contactsDialog = document.querySelector("#contacts-dialog");
const callDialog = document.querySelector("#call-dialog");
const sendDialog = document.querySelector("#send-dialog");
let localCallStream = null;
const toastRegion = document.createElement("div");
toastRegion.className = "toast-region";
toastRegion.setAttribute("aria-live", "polite");
document.body.append(toastRegion);

function showToast(message) {
  const toast = document.createElement("div");
  toast.className = "toast";
  toast.textContent = message;
  toastRegion.append(toast);
  setTimeout(() => toast.remove(), 3200);
}

function setActiveCommunity(name, members) {
  document.querySelector(".chat-title strong").textContent = name;
  document.querySelector(".chat-title span").textContent =
    `Community · ${members} members`;
  document.querySelector(".community-profile h2").textContent = name;
}

openCreate?.addEventListener("click", () => dialog.showModal());
closeCreate?.addEventListener("click", () => dialog.close());

createForm?.addEventListener("submit", async (event) => {
  event.preventDefault();
  const formData = new FormData(createForm);
  createStatus.textContent = "Creating...";
  try {
    const response = await fetch("/api/community", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: formData.get("name"),
        description: formData.get("description")
      })
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error);
    createStatus.textContent = "Community created";
    dialog.close();
  } catch (error) {
    createStatus.textContent = error instanceof Error ? error.message : "Could not create community";
  }
});

document.querySelectorAll(".tab").forEach((tab) => {
  tab.addEventListener("click", () => {
    document.querySelectorAll(".tab").forEach((item) => item.classList.remove("active"));
    tab.classList.add("active");
    const name = tab.dataset.tab;
    if (name === "announcements") {
      tabContent.innerHTML = `
        <article class="message announcement">
          <div class="message-meta"><span class="sender-avatar">JM</span><div><strong>Jasper’s Market</strong><small>Community Admin · 10:42 AM</small></div></div>
          <h2>Fresh delivery arriving this Friday!</h2>
          <p>We’re bringing in local seasonal produce. Visit the Market Updates group to reserve your basket.</p>
          <div class="message-actions"><button class="reaction-button">👍 <span>24</span></button><button class="reaction-button">❤️ <span>18</span></button><button class="reply-button">Reply</button></div>
        </article>
        <article class="message"><div class="message-meta"><span class="sender-avatar gold">AT</span><div><strong>Amina Tariq</strong><small>10:48 AM</small></div></div><p>Is the weekend basket available for curbside pickup?</p><div class="message-actions"><button class="reply-button">Reply</button></div></article>
        <article class="message"><div class="message-meta"><span class="sender-avatar green">KM</span><div><strong>Kamal Mirza</strong><small>11:03 AM</small></div></div><p>Yes, both pickup and delivery slots are open now.</p></article>`;
      bindDynamicActions();

      document.querySelector("#close-send")?.addEventListener("click", () =>
        sendDialog?.close()
      );

      document.querySelector("#send-wa-message")?.addEventListener("click", () => {
        sendDialog?.showModal();
      });

      document.querySelector("#send-form")?.addEventListener("submit", async (event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const recipient = String(data.get("recipient")).trim();
        const message = String(data.get("message")).trim();
        const status = document.querySelector("#send-status");
        if (!/^\+?[1-9]\d{7,14}$/.test(recipient) || !message) {
          status.textContent = "Enter a valid phone number and message";
          return;
        }
        status.textContent = "Sending...";
        try {
          const configResponse = await fetch("/api/config");
          const config = await configResponse.json();
          const endpoint = config.waConfigured ? "/api/wa/send" : "/api/messages";
          const response = await fetch(endpoint, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(
              config.waConfigured
                ? { to: recipient.replace(/^\+/, ""), text: message }
                : { recipient: recipient.replace(/^\+/, ""), text: message }
            ),
          });
          const result = await response.json();
          if (!response.ok) {
            throw new Error(
              typeof result.error === "string"
                ? result.error
                : result.error?.message ?? "WhatsApp send failed"
            );
          }
          status.textContent = config.waConfigured
            ? "Message accepted by WhatsApp"
            : "Message saved to local outbox";
          showToast(
            config.waConfigured
              ? "WhatsApp message sent"
              : "Local message delivered"
          );
        } catch (error) {
          status.textContent =
            error instanceof Error ? error.message : "WhatsApp send failed";
        }
      });

      document.querySelector("#open-login")?.addEventListener("click", () =>
        loginDialog?.showModal()
      );
      document.querySelector("#close-login")?.addEventListener("click", () =>
        loginDialog?.close()
      );
      document.querySelector("#open-contacts")?.addEventListener("click", () =>
        contactsDialog?.showModal()
      );
      document.querySelector("#close-contacts")?.addEventListener("click", () =>
        contactsDialog?.close()
      );

      document.querySelector("#login-form")?.addEventListener("submit", (event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const displayName = String(data.get("displayName")).trim();
        const phone = String(data.get("phone")).trim();
        const status = document.querySelector("#login-status");
        if (!displayName || !/^\+?[1-9]\d{7,14}$/.test(phone)) {
          status.textContent = "Enter a valid international phone number";
          return;
        }
        localStorage.setItem("wa-profile", JSON.stringify({ displayName, phone }));
        document.querySelector("#open-login").textContent = displayName
          .split(/\s+/)
          .map((part) => part[0])
          .join("")
          .slice(0, 2)
          .toUpperCase();
        status.textContent = "Profile saved on this device";
        showToast(`Profile saved for ${displayName}`);
        loginDialog?.close();
      });

      function parseManualContactsForSave(text) {
        return text
          .split(/\n|;/)
          .map((line) => line.trim())
          .filter(Boolean)
          .map((line) => {
            const [name, phone] = line.split(",").map((value) => value?.trim());
            return { name: name || "WhatsApp Contact", phone: phone || "" };
          })
          .filter((contact) => /^\+?[1-9]\d{7,14}$/.test(contact.phone));
      }

      document.querySelector("#pick-contacts")?.addEventListener("click", async () => {
        if (!("contacts" in navigator && "ContactsManager" in window)) {
          showToast("Phone Contact Picker unavailable; enter contacts manually");
          return;
        }
        try {
          const selected = await navigator.contacts.select(["name", "tel"], {
            multiple: true,
          });
          const contacts = selected.flatMap((contact) =>
            (contact.tel ?? []).map((phone) => ({
              name: contact.name?.[0] ?? "WhatsApp Contact",
              phone: String(phone).replace(/[^\d+]/g, ""),
            }))
          );
          localStorage.setItem("wa-contacts", JSON.stringify(contacts));
          document.querySelector("#contacts-status").textContent =
            `${contacts.length} contacts imported`;
          showToast(`${contacts.length} phone contacts imported`);
        } catch (error) {
          if (error?.name !== "AbortError") {
            showToast("Phone contact permission was not granted");
          }
        }
      });

      document.querySelector("#contacts-form")?.addEventListener("submit", (event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const manual = parseManualContactsForSave(String(data.get("contacts") ?? ""));
        const existing = JSON.parse(localStorage.getItem("wa-contacts") ?? "[]");
        const combined = [...existing];
        manual.forEach((contact) => {
          if (!combined.some((item) => item.phone === contact.phone)) {
            combined.push(contact);
          }
        });
        localStorage.setItem("wa-contacts", JSON.stringify(combined));
        document.querySelector("#contacts-status").textContent =
          `${combined.length} contacts saved`;
        showToast(`${combined.length} contacts saved`);
        contactsDialog?.close();
      });

      async function startLiveLocalCall() {
        if (!navigator.mediaDevices?.getUserMedia) {
          showToast("WebRTC camera and microphone are unavailable");
          return;
        }
        try {
          localCallStream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: "user" },
            audio: {
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true,
            },
          });
          document.querySelector("#local-video").srcObject = localCallStream;
          document.querySelector("#call-title").textContent =
            `${document.querySelector(".chat-title strong").textContent} call`;
          callDialog?.showModal();
        } catch {
          showToast("Camera or microphone permission was denied");
        }
      }

      function stopLiveLocalCall() {
        localCallStream?.getTracks().forEach((track) => track.stop());
        localCallStream = null;
        if (document.querySelector("#local-video")) {
          document.querySelector("#local-video").srcObject = null;
        }
        callDialog?.close();
        showToast("Call ended");
      }

      document.querySelector("#open-call")?.addEventListener("click", startLiveLocalCall);
      document.querySelector("#close-call")?.addEventListener("click", stopLiveLocalCall);
      document.querySelector("#end-call")?.addEventListener("click", stopLiveLocalCall);

      document.querySelector("#toggle-mic")?.addEventListener("click", (event) => {
        const track = localCallStream?.getAudioTracks()[0];
        if (!track) return;
        track.enabled = !track.enabled;
        event.currentTarget.textContent = track.enabled ? "Mic" : "Mic Off";
      });

      document.querySelector("#toggle-camera")?.addEventListener("click", (event) => {
        const track = localCallStream?.getVideoTracks()[0];
        if (!track) return;
        track.enabled = !track.enabled;
        event.currentTarget.textContent = track.enabled ? "Camera" : "Camera Off";
      });

      const profile = JSON.parse(localStorage.getItem("wa-profile") ?? "null");
      if (profile?.displayName) {
        document.querySelector("#open-login").textContent =
          profile.displayName
            .split(/\s+/)
            .map((part) => part[0])
            .join("")
            .slice(0, 2)
            .toUpperCase();
      }

      document.querySelector("#open-login")?.addEventListener("click", () =>
        loginDialog.showModal()
      );
      document.querySelector("#close-login")?.addEventListener("click", () =>
        loginDialog.close()
      );

      document.querySelector("#login-form")?.addEventListener("submit", (event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const displayName = String(data.get("displayName")).trim();
        const phone = String(data.get("phone")).trim();
        if (!displayName || !/^\+?[1-9]\d{7,14}$/.test(phone)) {
          document.querySelector("#login-status").textContent =
            "Enter a valid international phone number";
          return;
        }
        localStorage.setItem(
          "wa-profile",
          JSON.stringify({ displayName, phone })
        );
        document.querySelector("#open-login").textContent =
          displayName
            .split(/\s+/)
            .map((part) => part[0])
            .join("")
            .slice(0, 2)
            .toUpperCase();
        document.querySelector("#login-status").textContent = "Profile saved";
        showToast(`Signed in as ${displayName}`);
        loginDialog.close();
      });

      document.querySelector("#open-contacts")?.addEventListener("click", () =>
        contactsDialog.showModal()
      );
      document.querySelector("#close-contacts")?.addEventListener("click", () =>
        contactsDialog.close()
      );

      function parseManualContacts(text) {
        return text
          .split(/\n|;/)
          .map((line) => line.trim())
          .filter(Boolean)
          .map((line) => {
            const [name, phone] = line.split(",").map((value) => value?.trim());
            return {
              name: name || "WhatsApp Contact",
              phone: phone || "",
            };
          })
          .filter((contact) => /^\+?[1-9]\d{7,14}$/.test(contact.phone));
      }

      document.querySelector("#pick-contacts")?.addEventListener("click", async () => {
        if (!("contacts" in navigator && "ContactsManager" in window)) {
          showToast("Contact Picker is unavailable. Use manual entry.");
          return;
        }
        try {
          const selected = await navigator.contacts.select(
            ["name", "tel"],
            { multiple: true }
          );
          const contacts = selected.flatMap((contact) =>
            (contact.tel ?? []).map((phone) => ({
              name: contact.name?.[0] ?? "WhatsApp Contact",
              phone: String(phone).replace(/[^\d+]/g, ""),
            }))
          );
          localStorage.setItem("wa-contacts", JSON.stringify(contacts));
          document.querySelector("#contacts-status").textContent =
            `${contacts.length} contacts imported`;
          showToast(`${contacts.length} phone contacts imported`);
        } catch (error) {
          if (error?.name !== "AbortError") {
            showToast("Contact permission was not granted");
          }
        }
      });

      document.querySelector("#contacts-form")?.addEventListener("submit", (event) => {
        event.preventEvent?.();
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const manual = parseManualContacts(String(data.get("contacts") ?? ""));
        const existing = JSON.parse(
          localStorage.getItem("wa-contacts") ?? "[]"
        );
        const combined = [...existing];
        manual.forEach((contact) => {
          if (!combined.some((item) => item.phone === contact.phone)) {
            combined.push(contact);
          }
        });
        localStorage.setItem("wa-contacts", JSON.stringify(combined));
        document.querySelector("#contacts-status").textContent =
          `${combined.length} contacts saved`;
        showToast(`${combined.length} contacts saved`);
        contactsDialog.close();
      });

      async function startLocalCall() {
        if (!navigator.mediaDevices?.getUserMedia) {
          showToast("WebRTC camera and microphone are unavailable");
          return;
        }
        try {
          localCallStream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: "user" },
            audio: {
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true,
            },
          });
          document.querySelector("#local-video").srcObject = localCallStream;
          document.querySelector("#call-title").textContent =
            document.querySelector(".chat-title strong").textContent + " call";
          callDialog.showModal();
        } catch {
          showToast("Camera or microphone permission was denied");
        }
      }

      function stopLocalCall() {
        localCallStream?.getTracks().forEach((track) => track.stop());
        localCallStream = null;
        document.querySelector("#local-video").srcObject = null;
        callDialog.close();
        showToast("Call ended");
      }

      document.querySelector("#open-call")?.addEventListener("click", startLocalCall);
      document.querySelector("#close-call")?.addEventListener("click", stopLocalCall);
      document.querySelector("#end-call")?.addEventListener("click", stopLocalCall);

      document.querySelector("#toggle-mic")?.addEventListener("click", (event) => {
        const track = localCallStream?.getAudioTracks()[0];
        if (!track) return;
        track.enabled = !track.enabled;
        event.currentTarget.textContent = track.enabled ? "Mic" : "Mic Off";
        event.currentTarget.classList.toggle("selected", !track.enabled);
      });

      document.querySelector("#toggle-camera")?.addEventListener("click", (event) => {
        const track = localCallStream?.getVideoTracks()[0];
        if (!track) return;
        track.enabled = !track.enabled;
        event.currentTarget.textContent = track.enabled ? "Camera" : "Camera Off";
        event.currentTarget.classList.toggle("selected", !track.enabled);
      });

      async function refreshWhatsAppStatus() {
        const status = document.querySelector("#api-status");
        if (!status) return;
        try {
          const response = await fetch("/api/config");
          const config = await response.json();
          status.textContent = config.waConfigured
            ? `WhatsApp API configured · ${config.apiVersion ?? "v21.0"}`
            : "WhatsApp API credentials not configured";
        } catch {
          status.textContent = "WhatsApp API status unavailable";
        }
      }

      document.querySelector("#send-wa-message")?.addEventListener("click", () => {
        sendDialog?.showModal();
      });

      refreshWhatsAppStatus();
      return;
    }
    if (name === "groups") {
      tabContent.innerHTML = `
        <article class="message announcement"><h2>Community groups</h2><p>6 of 100 linked groups are available.</p></article>
        <article class="message group-card"><h2>Market Updates</h2><p>Orders, deliveries, and weekly produce notes.</p><div class="message-actions"><button class="join-group" data-group="Market Updates">Open group</button></div></article>
        <article class="message group-card"><h2>Local Growers</h2><p>Meet growers and discuss seasonal harvests.</p><div class="message-actions"><button class="join-group" data-group="Local Growers">Open group</button></div></article>
        <article class="message group-card"><h2>Customer Support</h2><p>Ask the team about products and pickup.</p><div class="message-actions"><button class="join-group" data-group="Customer Support">Open group</button></div></article>`;
      bindDynamicActions();
      return;
    }
    tabContent.innerHTML = `
      <article class="message announcement"><h2>Friday Delivery Meetup</h2><p>Friday · 4:00 PM–5:30 PM · Market courtyard</p><div class="message-actions"><button class="rsvp-button" data-status="Going">Going · 42</button><button class="rsvp-button" data-status="Maybe">Maybe · 12</button></div></article>
      <article class="message"><h2>Grower Showcase</h2><p>Saturday · 11:00 AM · Community hall</p><div class="message-actions"><button class="rsvp-button" data-status="Going">Going · 28</button><button class="rsvp-button" data-status="Maybe">Maybe · 8</button></div></article>`;
    bindDynamicActions();
  });
});

composer?.addEventListener("submit", (event) => {
  event.preventDefault();
  const text = messageInput.value.trim();
  if (!text) return;
  const message = document.createElement("article");
  message.className = "message";
  message.style.marginLeft = "auto";
  message.style.borderRadius = "14px 4px 14px 14px";
  message.innerHTML = `<div class="message-meta"><span class="sender-avatar">AK</span><div><strong>You</strong><small>Now</small></div></div><p></p>`;
  message.querySelector("p").textContent = text;
  tabContent.append(message);
  messageInput.value = "";
  tabContent.scrollTop = tabContent.scrollHeight;
});

searchInput?.addEventListener("input", () => {
  const query = searchInput.value.trim().toLowerCase();
  document.querySelectorAll(".community-card").forEach((card) => {
    card.hidden = !card.textContent.toLowerCase().includes(query);
  });
});

document.querySelectorAll(".community-card").forEach((card) => {
  card.addEventListener("click", () => {
    document.querySelectorAll(".community-card").forEach((item) =>
      item.classList.remove("active")
    );
    card.classList.add("active");
    if (card.dataset.community === "design") {
      setActiveCommunity("Design Society", "482");
      showToast("Opened Design Society");
    } else {
      setActiveCommunity("Jasper’s Market", "1,284");
      showToast("Opened Jasper’s Market");
    }
  });
});

document.querySelectorAll(".nav-item").forEach((item) => {
  item.addEventListener("click", () => {
    document.querySelectorAll(".nav-item").forEach((nav) =>
      nav.classList.remove("active")
    );
    item.classList.add("active");
    const view = item.dataset.view;
    showToast(`${view.charAt(0).toUpperCase() + view.slice(1)} view selected`);
  });
});

document.querySelector(".sidebar-footer .icon-button")?.addEventListener("click", () => {
  showToast("Privacy and settings opened");
});

document.querySelector("#header-avatar")?.addEventListener("click", () => {
  document.querySelector(".details-panel")?.classList.remove("hidden");
  showToast("Community information opened");
});

document.querySelector(".details-header .icon-button")?.addEventListener("click", () => {
  document.querySelector(".details-panel")?.classList.toggle("hidden");
});

document.querySelectorAll(".header-actions .icon-button").forEach((button, index) => {
  button.addEventListener("click", () => {
    showToast(index === 0 ? "Search opened" : "Community information opened");
  });
});

document.querySelector(".attach-button")?.addEventListener("click", () => {
  showToast("Attachment picker is ready");
});

function bindDynamicActions() {
  tabContent.querySelectorAll(".reaction-button").forEach((button) => {
    button.addEventListener("click", () => {
      button.classList.toggle("selected");
      showToast(button.classList.contains("selected") ? "Reaction added" : "Reaction removed");
    });
  });
  tabContent.querySelectorAll(".reply-button").forEach((button) => {
    button.addEventListener("click", () => {
      messageInput.focus();
      messageInput.placeholder = "Reply to community message";
      showToast("Reply mode active");
    });
  });
  tabContent.querySelectorAll(".join-group").forEach((button) => {
    button.addEventListener("click", () => {
      showToast(`Opened ${button.dataset.group}`);
    });
  });
  tabContent.querySelectorAll(".rsvp-button").forEach((button) => {
    button.addEventListener("click", () => {
      tabContent.querySelectorAll(".rsvp-button").forEach((item) =>
        item.classList.remove("selected")
      );
      button.classList.add("selected");
      showToast(`RSVP: ${button.dataset.status}`);
    });
  });
}

bindDynamicActions();
