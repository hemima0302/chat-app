import React, { useState, useEffect, useRef } from 'react';
import { initializeApp } from 'firebase/app';
import { getAuth, signInAnonymously, signInWithCustomToken, onAuthStateChanged } from 'firebase/auth';
import { getFirestore, collection, addDoc, query, orderBy, onSnapshot, serverTimestamp } from 'firebase/firestore';

// Define global variables for Firebase configuration and app ID.
// These are typically provided by the Canvas environment.
const appId = typeof __app_id !== 'undefined' ? __app_id : 'whatsapp-clone-app';
const firebaseConfig = typeof _firebase_config !== 'undefined' ? JSON.parse(_firebase_config) : {};
const initialAuthToken = typeof __initial_auth_token !== 'undefined' ? __initial_auth_token : null;

// Main App component for the chat application
const App = () => {
  // State variables for managing chat data and Firebase instances
  const [messages, setMessages] = useState([]); // Stores chat messages
  const [newMessage, setNewMessage] = useState(''); // Stores the current message being typed
  const [userId, setUserId] = useState(null); // Stores the authenticated user's ID
  const [userName, setUserName] = useState('Guest'); // Stores a display name for the user
  const [loading, setLoading] = useState(true); // Indicates if data is being loaded (for initial auth/data fetch)
  const [error, setError] = useState(null); // Stores any error messages
  const [db, setDb] = useState(null); // Firestore database instance
  const [auth, setAuth] = useState(null); // Firebase Auth instance
  const [activeChat, setActiveChat] = useState({ id: 'general', name: 'General Chat', profilePic: 'https://placehold.co/100x100/075E54/FFFFFF?text=GC' }); // Represents the currently active chat/channel
  const [isAiTyping, setIsAiTyping] = useState(false); // Indicates if AI is generating a response
  const [activeSidebarTab, setActiveSidebarTab] = useState('chats'); // New state for active sidebar tab: 'profile', 'chats', 'status', 'channels', 'starred', 'settings'
  const [showSettingsModal, setShowSettingsModal] = useState(false); // State for settings modal
  const [showProfileView, setShowProfileView] = useState(false); // New state to control profile view visibility in chat panel
  const [showEmojiPicker, setShowEmojiPicker] = useState(false); // State for emoji picker visibility
  const [showAttachmentMenu, setShowAttachmentMenu] = useState(false); // State for attachment menu visibility

  // Ref to automatically scroll to the bottom of the chat messages
  const messagesEndRef = useRef(null);
  const attachmentButtonRef = useRef(null); // Ref for the attachment button to position menu

  // Effect hook for Firebase initialization and authentication
  useEffect(() => {
    const initializeFirebase = async () => {
      try {
        // Initialize Firebase app
        const app = initializeApp(firebaseConfig);
        const authInstance = getAuth(app);
        const dbInstance = getFirestore(app);

        setAuth(authInstance);
        setDb(dbInstance);

        // Sign in the user
        if (initialAuthToken) {
          // Use custom token if provided (for authenticated Canvas environments)
          await signInWithCustomToken(authInstance, initialAuthToken);
        } else {
          // Otherwise, sign in anonymously
          await signInAnonymously(authInstance);
        }

        // Listen for auth state changes to get the user ID
        onAuthStateChanged(authInstance, (user) => {
          if (user) {
            setUserId(user.uid);
            // Assign a simple user name based on a part of the UID for display
            setUserName(User-${user.uid.substring(0, 6)});
          } else {
            setUserId(null);
            setUserName('Guest');
          }
          setLoading(false); // Authentication is ready
        });

      } catch (err) {
        console.error("Error initializing Firebase or authenticating:", err);
        setError("Failed to initialize chat. Please try again later.");
        setLoading(false);
      }
    };

    initializeFirebase();
  }, []); // Run only once on component mount

  // Effect hook for fetching and listening to real-time messages from Firestore
  useEffect(() => {
    // Only proceed if Firebase instances and user ID are available and activeSidebarTab is 'chats' and not showing profile
    if (db && userId && activeChat.id && activeSidebarTab === 'chats' && !showProfileView) {
      // The collection path now includes the active chat ID to simulate different conversations
      const messagesCollectionRef = collection(db, artifacts/${appId}/public/data/chats/${activeChat.id}/messages);
      // Create a query to order messages by timestamp
      const q = query(messagesCollectionRef, orderBy('timestamp', 'asc'));

      // Set up a real-time listener for messages
      const unsubscribe = onSnapshot(q, (snapshot) => {
        const fetchedMessages = snapshot.docs.map(doc => ({
          id: doc.id,
          ...doc.data()
        }));
        setMessages(fetchedMessages);
        setLoading(false);
      }, (err) => {
        console.error("Error fetching messages:", err);
        setError("Failed to load messages. Please check your connection.");
        setLoading(false);
      });

      // Clean up the listener when the component unmounts or dependencies change
      return () => unsubscribe();
    } else if (activeSidebarTab !== 'chats' || showProfileView) {
      // Clear messages if not in chats tab or if profile view is active
      setMessages([]);
      setLoading(false);
    }
  }, [db, userId, appId, activeChat.id, activeSidebarTab, showProfileView]); // Re-run if db, userId, appId, activeChat.id, activeSidebarTab, or showProfileView changes

  // Effect hook to scroll to the bottom of the chat whenever messages change
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  // Function to send message to AI
  const sendToAI = async (prompt) => {
    setIsAiTyping(true); // Set AI typing indicator
    try {
      // Add user's message to Firestore first for AI chat
      await addDoc(collection(db, artifacts/${appId}/public/data/chats/${activeChat.id}/messages), {
        senderId: userId,
        senderName: userName,
        text: prompt,
        timestamp: serverTimestamp(),
      });

      let chatHistory = [];
      // Build chat history for the AI, focusing on the current prompt
      chatHistory.push({ role: "user", parts: [{ text: prompt }] });

      const payload = { contents: chatHistory };
      const apiKey = ""; // Canvas will provide this at runtime
      const apiUrl = https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${apiKey};

      const response = await fetch(apiUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      const result = await response.json();

      if (result.candidates && result.candidates.length > 0 &&
        result.candidates[0].content && result.candidates[0].content.parts &&
        result.candidates[0].content.parts.length > 0) {
        const aiText = result.candidates[0].content.parts[0].text;

        // Add AI's response to Firestore
        await addDoc(collection(db, artifacts/${appId}/public/data/chats/${activeChat.id}/messages), {
          senderId: 'ai-assistant', // Unique ID for AI
          senderName: 'AI Assistant',
          text: aiText,
          timestamp: serverTimestamp(),
        });
      } else {
        console.error("AI response structure unexpected:", result);
        setError("AI did not return a valid response.");
        await addDoc(collection(db, artifacts/${appId}/public/data/chats/${activeChat.id}/messages), {
          senderId: 'ai-assistant',
          senderName: 'AI Assistant',
          text: "Sorry, I couldn't generate a response.",
          timestamp: serverTimestamp(),
        });
      }
    } catch (err) {
      console.error("Error communicating with AI:", err);
      setError("Failed to get response from AI. Please try again.");
      await addDoc(collection(db, artifacts/${appId}/public/data/chats/${activeChat.id}/messages), {
        senderId: 'ai-assistant',
        senderName: 'AI Assistant',
        text: "There was an error processing your request.",
        timestamp: serverTimestamp(),
      });
    } finally {
      setIsAiTyping(false); // Clear AI typing indicator
    }
  };


  // Function to handle sending a new message (either to Firestore or AI)
  const sendMessage = async (e) => {
    e.preventDefault(); // Prevent default form submission
    if (newMessage.trim() === '' || !db || !userId || !activeChat.id) {
      return; // Don't send empty messages or if not authenticated/db not ready
    }

    const messageToSend = newMessage.trim();
    setNewMessage(''); // Clear the input field immediately

    if (activeChat.id === 'ai-chat') {
      await sendToAI(messageToSend);
    } else {
      try {
        // Add the new message to the Firestore collection for the active chat
        await addDoc(collection(db, artifacts/${appId}/public/data/chats/${activeChat.id}/messages), {
          senderId: userId,
          senderName: userName, // Use the dynamically assigned user name
          text: messageToSend,
          timestamp: serverTimestamp(), // Firestore server timestamp for accurate ordering
        });
      } catch (err) {
        console.error("Error sending message:", err);
        setError("Failed to send message. Please try again.");
      }
    }
    setShowEmojiPicker(false); // Close emoji picker after sending
  };

  // Dummy list of chats/contacts for the sidebar
  const chats = [
    { id: 'general', name: 'General Chat', profilePic: 'https://placehold.co/100x100/075E54/FFFFFF?text=GC' }, // WhatsApp Green
    { id: 'ai-chat', name: 'AI Assistant', profilePic: 'https://placehold.co/100x100/DCF8C6/000000?text=AI' }, // Light Green (for AI messages)
    { id: 'friends', name: 'Friends Group', profilePic: 'https://placehold.co/100x100/128C7E/FFFFFF?text=FG' }, // WhatsApp Dark Green
    { id: 'work', name: 'Work Colleagues', profilePic: 'https://placehold.co/100x100/25D366/FFFFFF?text=WC' }, // WhatsApp Light Green
    { id: 'family', name: 'Family Circle', profilePic: 'https://placehold.co/100x100/075E54/FFFFFF?text=FC' },
    { id: 'project-x', name: 'Project X Team', profilePic: 'https://placehold.co/100x100/128C7E/FFFFFF?text=PX' },
    { id: 'design-crew', name: 'Design Crew', profilePic: 'https://placehold.co/100x100/25D366/FFFFFF?text=DC' },
    { id: 'marketing', name: 'Marketing Squad', profilePic: 'https://placehold.co/100x100/075E54/FFFFFF?text=MS' },
    { id: 'support-team', name: 'Support Team', profilePic: 'https://placehold.co/100x100/128C7E/FFFFFF?text=ST' },
  ];

  // Placeholder functions for the new buttons
  const handleVoiceClick = () => {
    console.log("Voice button clicked!");
    alert("Initiating voice recording... (Feature not fully implemented)");
  };

  const handleFilesClick = () => {
    console.log("Files button clicked!");
    setShowAttachmentMenu(prev => !prev); // Toggle attachment menu
    setShowEmojiPicker(false); // Close emoji picker if open
  };

  const handleLocationClick = () => {
    console.log("Location button clicked!");
    alert("Requesting location data... (Feature not fully implemented)");
    setShowAttachmentMenu(false); // Close menu after action
  };

  // New placeholder functions for expanded features
  const handlePhoneCall = () => {
    console.log("Phone call button clicked!");
    alert("Initiating a phone call... (Feature not fully implemented)");
  };

  const handleVideoCall = () => {
    console.log("Video call button clicked!");
    alert("Initiating a video call... (Feature not fully implemented)");
  };

  const handleSettings = () => {
    console.log("Settings button clicked!");
    setShowSettingsModal(true); // Show settings modal
  };

  const handleCreateStatus = () => {
    console.log("Create Status button clicked!");
    alert("Opening status creation... (Feature not fully implemented)");
  };

  const handleProfileSettings = () => {
    console.log("Profile Settings clicked!");
    alert("Opening profile settings... (Feature not fully implemented)");
  };

  // New attachment handlers
  const handleSendPhotoVideo = () => {
    console.log("Send Photo/Video clicked!");
    alert("Opening gallery to select photo/video... (Not implemented)");
    setShowAttachmentMenu(false);
  };

  const handleSendDocument = () => {
    console.log("Send Document clicked!");
    alert("Opening file browser to select document... (Not implemented)");
    setShowAttachmentMenu(false);
  };

  const handleSendPoll = () => {
    console.log("Send Poll clicked!");
    alert("Creating a new poll... (Not implemented)");
    setShowAttachmentMenu(false);
  };

  const handleSendDrawing = () => {
    console.log("Send Drawing clicked!");
    alert("Opening drawing canvas... (Not implemented)");
    setShowAttachmentMenu(false);
  };

  const handleEmojiClick = (emoji) => {
    setNewMessage(prevMsg => prevMsg + emoji);
    // Optionally close picker after emoji selection, or keep open for multiple
    // setShowEmojiPicker(false);
  };

  const emojis = ['😀', '😂', '😍', '👍', '🙏', '💯', '🔥', '🎉', '💡', '🚀', '💻', '📱', '📚', '🍕', '☕', '🌟'];


  // Render the chat application UI
  return (
    <div className="min-h-screen bg-[#111B21] text-gray-100 font-inter flex flex-col items-center justify-center p-0 sm:p-4">
      <div className="bg-[#111B21] rounded-lg shadow-2xl w-full max-w-full sm:max-w-7xl h-screen sm:h-[95vh] flex overflow-hidden"> {/* Increased max-w-7xl */}

        {/* Vertical Left Navigation Bar (WhatsApp Desktop Style) */}
        <div className="w-16 bg-[#202C33] flex flex-col items-center py-4 border-r border-[#303E46]">
          {/* User Profile / Status */}
          <button
            onClick={() => { setActiveSidebarTab('profile'); setShowProfileView(true); }}
            className="w-10 h-10 rounded-full object-cover mb-6 border-2 border-gray-500 hover:border-[#25D366] transition-colors duration-200"
            title="My Profile"
          >
            <img src="https://placehold.co/100x100/075E54/FFFFFF?text=Me" alt="My Profile" className="w-full h-full rounded-full object-cover" />
          </button>

          {/* Navigation Icons */}
          <div className="flex flex-col space-y-6 flex-grow">
            <button
              onClick={() => { setActiveSidebarTab('chats'); setShowProfileView(false); }}
              className={p-1 rounded-full text-2xl ${activeSidebarTab === 'chats' ? 'text-[#25D366]' : 'text-gray-400 hover:text-gray-100'} transition-colors duration-200}
              title="Chats"
            >
              💬
            </button>
            <button
              onClick={() => { setActiveSidebarTab('status'); setShowProfileView(false); }}
              className={p-1 rounded-full text-2xl ${activeSidebarTab === 'status' ? 'text-[#25D366]' : 'text-gray-400 hover:text-gray-100'} transition-colors duration-200}
              title="Status"
            >
              🔄
            </button>
            <button
              onClick={() => { setActiveSidebarTab('channels'); setShowProfileView(false); }}
              className={p-1 rounded-full text-2xl ${activeSidebarTab === 'channels' ? 'text-[#25D366]' : 'text-gray-400 hover:text-gray-100'} transition-colors duration-200}
              title="Channels"
            >
              📢
            </button>
            <button
              onClick={() => { setActiveSidebarTab('starred'); setShowProfileView(false); }}
              className={p-1 rounded-full text-2xl ${activeSidebarTab === 'starred' ? 'text-[#25D366]' : 'text-gray-400 hover:text-gray-100'} transition-colors duration-200}
              title="Starred Messages"
            >
              ⭐
            </button>
          </div>

          {/* Settings Icon at bottom */}
          <button
            onClick={handleSettings}
            className={p-1 rounded-full text-2xl ${activeSidebarTab === 'settings' ? 'text-[#25D366]' : 'text-gray-400 hover:text-gray-100'} transition-colors duration-200}
            title="Settings"
          >
            ⚙
          </button>
        </div>


        {/* Main Content Area - Split into Sidebar Panel and Conversation Panel */}
        <div className="flex-1 flex overflow-hidden">
          {/* Sidebar Panel (Chats, Status, Calls content) */}
          <div className="w-full sm:w-[350px] bg-[#111B21] flex flex-col border-r border-[#303E46]">
            {/* Header for Sidebar Panel */}
            <div className="bg-[#202C33] p-4 flex justify-between items-center border-b border-[#303E46]">
              <h2 className="text-xl font-bold text-gray-100">{activeSidebarTab === 'chats' ? 'Chats' : activeSidebarTab === 'status' ? 'Status' : activeSidebarTab === 'calls' ? 'Calls' : 'WhatsApp'}</h2>
              <div className="flex space-x-4">
                {activeSidebarTab === 'chats' && (
                  <>
                    <button className="p-1 rounded-full text-gray-400 hover:text-gray-100" title="New Chat">
                      📝
                    </button>
                    <button className="p-1 rounded-full text-gray-400 hover:text-gray-100" title="Menu">
                      ⋮
                    </button>
                  </>
                )}
                {activeSidebarTab === 'status' && (
                   <button onClick={handleCreateStatus} className="p-1 rounded-full text-gray-400 hover:text-gray-100" title="Create Status">
                     ➕
                   </button>
                )}
                {activeSidebarTab === 'calls' && (
                   <button onClick={handlePhoneCall} className="p-1 rounded-full text-gray-400 hover:text-gray-100" title="New Call">
                     📞
                   </button>
                )}
              </div>
            </div>

            {/* Content based on active sidebar tab */}
            {activeSidebarTab === 'chats' && (
              <>
                {/* Search Bar */}
                <div className="p-3 border-b border-[#303E46]">
                  <input
                    type="text"
                    placeholder="Search or start new chat"
                    className="w-full p-2 rounded-lg bg-[#202C33] text-gray-100 placeholder-gray-500 focus:outline-none focus:ring-1 focus:ring-[#25D366]"
                  />
                </div>
                {/* Chat List */}
                <div className="flex-grow overflow-y-auto">
                  {chats.map((chat) => (
                    <div
                      key={chat.id}
                      onClick={() => { setActiveChat(chat); setShowProfileView(false); }}
                      className={`flex items-center p-4 border-b border-[#303E46] cursor-pointer transition-colors duration-200
                        ${activeChat.id === chat.id ? 'bg-[#2A3942]' : 'hover:bg-[#202C33]'}`}
                    >
                      <img src={chat.profilePic} alt={chat.name} className="w-12 h-12 rounded-full object-cover mr-4" />
                      <div className="flex-1">
                        <h3 className="text-lg font-semibold text-gray-100">{chat.name}</h3>
                        <p className="text-sm text-gray-400 truncate">Last message preview...</p>
                      </div>
                      <span className="text-xs text-gray-500">10:30 AM</span> {/* Placeholder for last message time */}
                    </div>
                  ))}
                </div>
              </>
            )}

            {activeSidebarTab === 'status' && (
              <div className="flex flex-col items-center justify-center flex-grow p-4 text-gray-400">
                <h3 className="text-xl font-semibold mb-4">Status Updates</h3>
                <p className="text-center mb-6">Share photos, videos, and text updates with your contacts.</p>
                <button
                  onClick={handleCreateStatus}
                  className="px-6 py-3 bg-[#25D366] text-white rounded-lg font-semibold hover:bg-[#128C7E] transition-colors duration-200"
                >
                  Create My Status
                </button>
                <div className="mt-8 text-sm text-gray-500">
                  <p>Recent updates will appear here.</p>
                </div>
              </div>
            )}

            {activeSidebarTab === 'calls' && (
              <div className="flex flex-col items-center justify-center flex-grow p-4 text-gray-400">
                <h3 className="text-xl font-semibold mb-4">Call History</h3>
                <p className="text-center mb-6">Start a call or view your recent calls.</p>
                <div className="flex space-x-4">
                  <button
                    onClick={handlePhoneCall}
                    className="px-6 py-3 bg-[#25D366] text-white rounded-lg font-semibold hover:bg-[#128C7E] transition-colors duration-200 flex items-center"
                  >
                    📞 New Call
                  </button>
                  <button
                    onClick={handleVideoCall}
                    className="px-6 py-3 bg-[#25D366] text-white rounded-lg font-semibold hover:bg-[#128C7E] transition-colors duration-200 flex items-center"
                  >
                    📹 New Video Call
                  </button>
                </div>
                <div className="mt-8 text-sm text-gray-500">
                  <p>Your call history will be displayed here.</p>
                </div>
              </div>
            )}

            {activeSidebarTab === 'profile' && (
              <div className="flex flex-col items-center p-8 overflow-y-auto flex-grow bg-[#0B141A] text-gray-100">
                <img src="https://placehold.co/100x100/075E54/FFFFFF?text=Me" alt="My Profile" className="w-32 h-32 rounded-full object-cover mb-4 border-4 border-[#25D366]" />
                <h3 className="text-3xl font-bold mb-2">My Profile</h3>
                <p className="text-gray-400 mb-6">Online</p>
                <div className="w-full bg-[#202C33] p-4 rounded-lg shadow-md">
                  <p className="text-gray-300 font-semibold mb-2">My Info</p>
                  <p className="text-gray-400">Hey there! I'm using WhatsApp.</p>
                </div>
                <button
                  onClick={handleProfileSettings}
                  className="mt-4 w-full px-6 py-3 bg-[#25D366] text-white rounded-lg font-semibold hover:bg-[#128C7E] transition-colors duration-200"
                >
                  Edit Profile
                </button>
              </div>
            )}
            {activeSidebarTab === 'channels' && (
              <div className="flex flex-col items-center justify-center flex-grow p-4 text-gray-400">
                <h3 className="text-xl font-semibold mb-4">Channels</h3>
                <p className="text-center mb-6">Follow channels to stay updated on topics you care about.</p>
                <button
                  className="px-6 py-3 bg-[#25D366] text-white rounded-lg font-semibold hover:bg-[#128C7E] transition-colors duration-200"
                >
                  Explore Channels
                </button>
              </div>
            )}
            {activeSidebarTab === 'starred' && (
              <div className="flex flex-col items-center justify-center flex-grow p-4 text-gray-400">
                <h3 className="text-xl font-semibold mb-4">Starred Messages</h3>
                <p className="text-center mb-6">Star messages to easily find them later.</p>
                <div className="mt-8 text-sm text-gray-500">
                  <p>No starred messages yet.</p>
                </div>
              </div>
            )}
          </div>

          {/* Conversation Panel (Right Side) */}
          <div className="flex-1 flex flex-col bg-[#0B141A] sm:block hidden"> {/* Hidden on small screens */}
            {/* Conversation Header */}
            <div className="bg-[#202C33] p-4 flex items-center justify-between border-b border-[#303E46]">
              <button onClick={() => setShowProfileView(true)} className="flex items-center flex-grow text-left">
                <img src={activeChat.profilePic} alt={activeChat.name} className="w-10 h-10 rounded-full object-cover mr-3" />
                <div>
                  <h2 className="text-xl font-semibold text-gray-100">{activeChat.name}</h2>
                  <p className="text-sm text-gray-400">online</p> {/* Placeholder status */}
                </div>
              </button>
              <div className="flex space-x-4">
                <button onClick={handleVideoCall} className="p-1 rounded-full text-gray-400 hover:text-gray-100" title="Video Call">
                  📹
                </button>
                <button onClick={handlePhoneCall} className="p-1 rounded-full text-gray-400 hover:text-gray-100" title="Voice Call">
                  📞
                </button>
                <button className="p-1 rounded-full text-gray-400 hover:text-gray-100" title="Search">
                  🔍
                </button>
                <button className="p-1 rounded-full text-gray-400 hover:text-gray-100" title="Menu">
                  ⋮
                </button>
              </div>
            </div>

            {/* Chat Messages Display */}
            <div
              className="flex-1 p-4 overflow-y-auto space-y-4"
              style={{
                backgroundImage: url('https://placehold.co/800x600/0B141A/0B141A?text=Abstract+Dark+Pattern'),
                backgroundSize: 'cover',
                backgroundPosition: 'center',
              }}
            >
              {loading ? (
                <div className="text-center text-gray-400">Loading messages...</div>
              ) : error ? (
                <div className="text-center text-red-500">{error}</div>
              ) : messages.length === 0 && !isAiTyping ? (
                <div className="text-center text-gray-400">No messages yet. Start the conversation!</div>
              ) : (
                messages.map((msg) => (
                  <div
                    key={msg.id}
                    className={flex ${msg.senderId === userId ? 'justify-end' : 'justify-start'}}
                  >
                    <div
                      className={`max-w-[70%] p-3 rounded-lg shadow-md relative ${
                        msg.senderId === userId
                          ? 'bg-[#075E54] text-white rounded-br-none' // Sent message color (WhatsApp Green)
                          : msg.senderId === 'ai-assistant'
                          ? 'bg-[#202C33] text-gray-100 rounded-bl-none'
                          : 'bg-[#202C33] text-gray-100 rounded-bl-none' // Received message color
                      }`}
                    >
                      {/* Sender name for received messages */}
                      {msg.senderId !== userId && (
                        <div className="font-semibold text-xs mb-1" style={{ color: msg.senderId === 'ai-assistant' ? '#DCF8C6' : '#25D366' }}> {/* AI text light green, others WhatsApp green */}
                          {msg.senderName}
                        </div>
                      )}
                      <p className="text-base break-words">{msg.text}</p>
                      <div className="text-xs text-gray-400 mt-1 text-right flex items-center justify-end">
                        {msg.timestamp?.toDate().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        {/* Tick marks for messages sent by the current user */}
                        {msg.senderId === userId && (
                          <span className="ml-1 text-[#DCF8C6]">✓✓</span> // Tick marks light green
                        )}
                      </div>
                    </div>
                  </div>
                ))
              )}
              {isAiTyping && (
                <div className="flex justify-start">
                  <div className="max-w-[70%] p-3 rounded-lg shadow-md bg-[#202C33] text-gray-100 rounded-bl-none">
                    <div className="font-semibold text-xs mb-1 text-[#DCF8C6]">AI Assistant</div> {/* AI typing text light green */}
                    <p className="text-base">AI is typing...</p>
                  </div>
                </div>
              )}
              {/* Empty div for auto-scrolling */}
              <div ref={messagesEndRef} />
            </div>

            {/* Message Input Area */}
            <form onSubmit={sendMessage} className="p-4 bg-[#202C33] flex items-center relative">
              {/* Emoji Picker */}
              {showEmojiPicker && (
                <div className="absolute bottom-full left-0 mb-2 p-2 bg-[#2A3942] rounded-lg shadow-lg grid grid-cols-8 gap-1 z-10 w-full max-w-sm">
                  {emojis.map((emoji, index) => (
                    <button
                      key={index}
                      type="button"
                      onClick={() => handleEmojiClick(emoji)}
                      className="p-1 text-xl hover:bg-gray-700 rounded-md transition-colors duration-100"
                    >
                      {emoji}
                    </button>
                  ))}
                </div>
              )}

              {/* Attachment Menu */}
              {showAttachmentMenu && (
                <div
                  className="absolute bottom-full left-1/2 -translate-x-1/2 mb-4 p-4 bg-[#2A3942] rounded-lg shadow-lg grid grid-cols-3 gap-4 z-10"
                  style={{ minWidth: '250px' }} // Ensure it's wide enough
                >
                  <button onClick={handleSendPhotoVideo} className="flex flex-col items-center text-gray-400 hover:text-gray-100">
                    <span className="text-3xl text-red-400">📷</span>
                    <span className="text-xs mt-1">Photo/Video</span>
                  </button>
                  <button onClick={handleSendDocument} className="flex flex-col items-center text-gray-400 hover:text-gray-100">
                    <span className="text-3xl text-blue-400">📄</span>
                    <span className="text-xs mt-1">Document</span>
                  </button>
                  <button onClick={handleLocationClick} className="flex flex-col items-center text-gray-400 hover:text-gray-100">
                    <span className="text-3xl text-green-400">📍</span>
                    <span className="text-xs mt-1">Location</span>
                  </button>
                  <button onClick={handleSendPoll} className="flex flex-col items-center text-gray-400 hover:text-gray-100">
                    <span className="text-3xl text-yellow-400">📊</span>
                    <span className="text-xs mt-1">Poll</span>
                  </button>
                  <button onClick={handleSendDrawing} className="flex flex-col items-center text-gray-400 hover:text-gray-100">
                    <span className="text-3xl text-purple-400">✍</span>
                    <span className="text-xs mt-1">Drawing</span>
                  </button>
                </div>
              )}

              <button
                type="button"
                onClick={() => { setShowEmojiPicker(prev => !prev); setShowAttachmentMenu(false); }}
                className="p-2 rounded-full text-gray-400 hover:bg-[#3A4A55] transition-colors duration-200"
                title="Emoji"
              >
                😀
              </button>
              <button
                type="button"
                onClick={handleFilesClick} // This now toggles the attachment menu
                className="ml-2 p-2 rounded-full text-gray-400 hover:bg-[#3A4A55] transition-colors duration-200"
                title="Attach"
                ref={attachmentButtonRef} // Assign ref to this button
              >
                📎
              </button>
              <input
                type="text"
                value={newMessage}
                onChange={(e) => setNewMessage(e.target.value)}
                placeholder="Type a message"
                className="flex-1 mx-2 p-3 rounded-lg bg-[#2A3942] text-gray-100 placeholder-gray-500 focus:outline-none focus:ring-1 focus:ring-[#25D366] transition-all duration-200"
                disabled={!userId || isAiTyping}
              />
              <button
                type="submit"
                className="p-3 rounded-full bg-[#25D366] text-white hover:bg-[#128C7E] focus:outline-none focus:ring-2 focus:ring-[#25D366] focus:ring-offset-2 focus:ring-offset-[#202C33] transition-all duration-200 shadow-lg disabled:opacity-50 disabled:cursor-not-allowed"
                disabled={!userId || isAiTyping}
                title="Send"
              >
                {newMessage.trim() === '' ? '🎤' : '➤'} {/* Microphone if empty, Send if text */}
              </button>
            </form>
          </div>

          {/* Profile View Panel (Right Side, replaces conversation when active) */}
          {activeSidebarTab === 'chats' && showProfileView && (
            <div className="flex-1 flex flex-col bg-[#0B141A] sm:block hidden text-gray-100">
              {/* Profile Header with Back Button */}
              <div className="w-full bg-[#202C33] p-4 flex items-center border-b border-[#303E46]">
                <button onClick={() => setShowProfileView(false)} className="text-gray-400 hover:text-white mr-3">
                  ←
                </button>
                <h2 className="text-xl font-semibold text-gray-100">Contact Info</h2>
              </div>
              {/* Profile Content */}
              <div className="flex flex-col items-center p-8 overflow-y-auto flex-grow">
                <img src={activeChat.profilePic} alt={activeChat.name} className="w-32 h-32 rounded-full object-cover mb-4 border-4 border-[#25D366]" />
                <h3 className="text-3xl font-bold mb-2">{activeChat.name}</h3>
                <p className="text-gray-400 mb-6">online</p> {/* Dummy status */}
                <div className="flex space-x-6 mb-8">
                  <button onClick={handlePhoneCall} className="flex flex-col items-center p-3 rounded-lg bg-[#2A3942] hover:bg-[#3A4A55] transition-colors duration-200">
                    <span className="text-2xl mb-1">📞</span>
                    <span className="text-sm">Call</span>
                  </button>
                  <button onClick={handleVideoCall} className="flex flex-col items-center p-3 rounded-lg bg-[#2A3942] hover:bg-[#3A4A55] transition-colors duration-200">
                    <span className="text-2xl mb-1">📹</span>
                    <span className="text-sm">Video</span>
                  </button>
                </div>
                {/* More profile details can go here */}
                <div className="w-full bg-[#202C33] p-4 rounded-lg shadow-md">
                  <p className="text-gray-300 font-semibold mb-2">Info</p>
                  <p className="text-gray-400">Hey there! I'm using WhatsApp.</p>
                </div>
                <div className="w-full bg-[#202C33] p-4 rounded-lg shadow-md mt-4">
                  <p className="text-gray-300 font-semibold mb-2">Media, Links, and Docs</p>
                  <p className="text-gray-400">No media shared yet.</p>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Settings Modal (remains unchanged) */}
        {showSettingsModal && (
          <div className="fixed inset-0 bg-black bg-opacity-75 flex items-center justify-center z-50">
            <div className="bg-[#2A3942] rounded-lg shadow-xl p-6 w-11/12 max-w-md text-gray-100">
              <h2 className="text-2xl font-bold mb-6 text-[#25D366]">Settings</h2> {/* Settings title WhatsApp green */}
              <ul className="space-y-4">
                <li>
                  <button
                    onClick={() => { handleProfileSettings(); setShowSettingsModal(false); }}
                    className="w-full text-left p-3 rounded-md bg-[#202C33] hover:bg-[#3A4A55] transition-colors duration-200 flex items-center"
                  >
                    👤 Profile Settings
                  </button>
                </li>
                <li>
                  <button
                    onClick={() => { alert("Notifications settings... (Not implemented)"); setShowSettingsModal(false); }}
                    className="w-full text-left p-3 rounded-md bg-[#202C33] hover:bg-[#3A4A55] transition-colors duration-200 flex items-center"
                  >
                    🔔 Notifications
                  </button>
                </li>
                <li>
                  <button
                    onClick={() => { alert("Privacy settings... (Not implemented)"); setShowSettingsModal(false); }}
                    className="w-full text-left p-3 rounded-md bg-[#202C33] hover:bg-[#3A4A55] transition-colors duration-200 flex items-center"
                  >
                    🔒 Privacy
                  </button>
                </li>
                <li>
                  <button
                    onClick={() => { alert("Help & About... (Not implemented)"); setShowSettingsModal(false); }}
                    className="w-full text-left p-3 rounded-md bg-[#202C33] hover:bg-[#3A4A55] transition-colors duration-200 flex items-center"
                  >
                    ❓ Help & About
                  </button>
                </li>
              </ul>
              <button
                onClick={() => setShowSettingsModal(false)}
                className="mt-8 w-full px-6 py-3 bg-red-600 text-white rounded-lg font-semibold hover:bg-red-700 transition-colors duration-200"
              >
                Close
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default App;